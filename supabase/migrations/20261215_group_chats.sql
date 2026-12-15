-- ============================================================================
-- Campusly — Group Chats Migration (Backward-Compatible Extension)
--
-- Extends public.conversations with native group metadata columns while
-- preserving 100% of existing 1-to-1 direct messages, participant-only RLS,
-- Realtime subscriptions, reactions, replies, read receipts, and calling.
-- ============================================================================

alter table public.conversations
  add column if not exists is_group boolean not null default false,
  add column if not exists group_name text not null default '',
  add column if not exists group_avatar_url text not null default '',
  add column if not exists created_by uuid references public.profiles(id) on delete set null;

create index if not exists idx_conversations_is_group
  on public.conversations (is_group)
  where is_group = true;

-- Allow any member of a group conversation to cleanly leave without weakening
-- the conversations_update_participant RLS policy.
create or replace function public.leave_group_conversation(
  p_conversation_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_conv public.conversations%rowtype;
  v_next_ids uuid[];
  v_next_profiles jsonb;
  v_next_unread jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id;

  if not found then
    raise exception 'Conversation not found';
  end if;

  if not (v_uid = any(v_conv.participant_ids)) then
    raise exception 'Not a participant of this conversation';
  end if;

  if not (v_conv.is_group or v_conv.id like 'grp_%' or array_length(v_conv.participant_ids, 1) > 2) then
    raise exception 'Only group conversations can be left';
  end if;

  v_next_ids := array_remove(v_conv.participant_ids, v_uid);
  v_next_profiles := coalesce(v_conv.participant_profiles, '{}'::jsonb) - v_uid::text;
  v_next_unread := coalesce(v_conv.unread_counts, '{}'::jsonb) - v_uid::text;

  if coalesce(array_length(v_next_ids, 1), 0) = 0 then
    delete from public.conversations where id = p_conversation_id;
    return jsonb_build_object('left', true, 'deleted', true);
  end if;

  update public.conversations
  set
    participant_ids = v_next_ids,
    participant_profiles = v_next_profiles,
    unread_counts = v_next_unread,
    updated_at = now()
  where id = p_conversation_id;

  delete from public.conversation_user_prefs
  where conversation_id = p_conversation_id and user_id = v_uid;

  return jsonb_build_object('left', true, 'deleted', false);
end;
$$;

grant execute on function public.leave_group_conversation(text) to authenticated;
