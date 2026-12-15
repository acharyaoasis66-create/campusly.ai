-- ============================================================================
-- Campusly — Free 1-to-1 Video Calling Extension (Backward-Compatible)
--
-- Extends existing `public.call_sessions` and `public.call_signals` tables
-- created in `20261215_quests_and_calling.sql` without modifying or resetting
-- any existing data or breaking existing audio calls.
-- ============================================================================

-- 1. Add call_type ('audio' | 'video') to public.call_sessions
alter table public.call_sessions
  add column if not exists call_type text not null default 'audio';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'call_sessions_call_type_check'
      and conrelid = 'public.call_sessions'::regclass
  ) then
    alter table public.call_sessions
      add constraint call_sessions_call_type_check
      check (call_type in ('audio', 'video'));
  end if;
end $$;

-- 2. Allow 'media_state' signals (camera on/off, audio-only switch, mute sync)
do $$
declare
  v_constraint text;
begin
  select c.conname into v_constraint
  from pg_constraint c
  where c.conrelid = 'public.call_signals'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%signal_type%';

  if v_constraint is not null then
    execute format('alter table public.call_signals drop constraint %I', v_constraint);
  end if;

  alter table public.call_signals
    add constraint call_signals_signal_type_check
    check (signal_type in ('offer', 'answer', 'ice', 'hangup', 'media_state'));
end $$;

-- 3. Unified authenticated call initiation RPC supporting 'audio' and 'video'
create or replace function public.start_call(
  p_conversation_id text,
  p_callee_id uuid,
  p_call_type text default 'audio'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_id uuid := auth.uid();
  v_caller public.profiles%rowtype;
  v_callee public.profiles%rowtype;
  v_call_id text;
  v_callee_busy boolean := false;
  v_call_type text := case when lower(trim(coalesce(p_call_type, 'audio'))) = 'video' then 'video' else 'audio' end;
begin
  if v_caller_id is null then
    raise exception 'Not authenticated.';
  end if;

  if v_caller_id = p_callee_id then
    raise exception 'You cannot call yourself.';
  end if;

  if not exists (
    select 1 from public.conversations
    where id = p_conversation_id
      and v_caller_id = any(participant_ids)
      and p_callee_id = any(participant_ids)
  ) then
    raise exception 'You must have a conversation with this student before calling.';
  end if;

  -- Check block lists on both sides
  if exists (
    select 1 from public.user_private_settings
    where (user_id = p_callee_id and v_caller_id = any(blocked_user_ids))
       or (user_id = v_caller_id and p_callee_id = any(blocked_user_ids))
  ) then
    raise exception 'Unable to place call to this user.';
  end if;

  -- Clean up any expired ringing invitations before checking busy state
  update public.call_sessions
  set status = 'missed',
      ended_at = now(),
      ended_reason = 'expired'
  where status = 'ringing' and expires_at <= now();

  -- End any stale ringing/connecting calls left open by this caller
  update public.call_sessions
  set status = 'ended',
      ended_at = now(),
      ended_reason = 'superseded'
  where caller_id = v_caller_id and status in ('ringing', 'connecting');

  -- Prevent duplicate simultaneous calls for the caller as well
  if exists (
    select 1 from public.call_sessions
    where (caller_id = v_caller_id or callee_id = v_caller_id)
      and status = 'connected'
  ) then
    raise exception 'You already have an active call in progress.';
  end if;

  select exists (
    select 1 from public.call_sessions
    where (callee_id = p_callee_id or caller_id = p_callee_id)
      and status in ('ringing', 'connecting', 'connected')
      and (status <> 'ringing' or expires_at > now())
  ) into v_callee_busy;

  select * into v_caller from public.profiles where id = v_caller_id;
  select * into v_callee from public.profiles where id = p_callee_id;

  if v_callee.id is null then
    raise exception 'Recipient not found.';
  end if;

  v_call_id := 'call_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 8);

  if v_callee_busy then
    insert into public.call_sessions (
      id, conversation_id, caller_id, callee_id,
      caller_name, caller_avatar_url, callee_name, callee_avatar_url,
      call_type, status, ended_reason, ended_at
    )
    values (
      v_call_id, p_conversation_id, v_caller_id, p_callee_id,
      v_caller.display_name, v_caller.avatar_url, v_callee.display_name, v_callee.avatar_url,
      v_call_type, 'busy', 'recipient_busy', now()
    );
    return jsonb_build_object('callId', v_call_id, 'status', 'busy', 'callType', v_call_type);
  end if;

  insert into public.call_sessions (
    id, conversation_id, caller_id, callee_id,
    caller_name, caller_avatar_url, callee_name, callee_avatar_url,
    call_type, status, expires_at
  )
  values (
    v_call_id, p_conversation_id, v_caller_id, p_callee_id,
    v_caller.display_name, v_caller.avatar_url, v_callee.display_name, v_callee.avatar_url,
    v_call_type, 'ringing', now() + interval '45 seconds'
  );

  return jsonb_build_object(
    'callId', v_call_id,
    'status', 'ringing',
    'callType', v_call_type,
    'callerName', v_caller.display_name,
    'calleeName', v_callee.display_name,
    'calleeAvatarUrl', v_callee.avatar_url
  );
end;
$$;

-- Preserve existing start_audio_call RPC signature cleanly by delegating to start_call
create or replace function public.start_audio_call(
  p_conversation_id text,
  p_callee_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.start_call(p_conversation_id, p_callee_id, 'audio');
end;
$$;

grant execute on function public.start_call(text, uuid, text) to authenticated;
grant execute on function public.start_audio_call(text, uuid) to authenticated;

notify pgrst, 'reload schema';
