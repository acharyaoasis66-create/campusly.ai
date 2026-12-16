-- ============================================================================
-- Campusly — Shareable Group Invitation Links & @Mentions Migration
--
-- Backward-compatible, idempotent migration adding:
-- 1. public.group_invites + RLS + hardened SECURITY DEFINER RPCs for both
--    Communities (public.communities) and Group Chats (public.conversations)
--    with cryptographically secure random tokens (pgcrypto).
-- 2. Structured mentions JSONB columns on posts, post_comments, direct_messages,
--    and study_room_messages + indexed public.content_mentions table.
-- 3. Ensures public.notifications allows 'mention' notification type.
-- ============================================================================

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. Shareable Group Invitation Links (Communities & Group Chats)
-- ============================================================================

create table if not exists public.group_invites (
  id text primary key,
  token text not null unique,
  target_type text not null check (target_type in ('community', 'group_chat')),
  target_id text not null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  uses_count integer not null default 0,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_group_invites_token on public.group_invites (token);
create index if not exists idx_group_invites_target
  on public.group_invites (target_type, target_id, created_at desc);

alter table public.group_invites enable row level security;

-- Participants of a community or group chat can view invites for their own group
drop policy if exists "group_invites_select_members" on public.group_invites;
create policy "group_invites_select_members" on public.group_invites
  for select to authenticated
  using (
    (
      target_type = 'community'
      and exists (
        select 1
        from public.community_members cm
        where cm.community_id = group_invites.target_id
          and cm.user_id = auth.uid()
      )
    )
    or (
      target_type = 'group_chat'
      and exists (
        select 1
        from public.conversations c
        where c.id = group_invites.target_id
          and auth.uid() = any(c.participant_ids)
      )
    )
  );

-- Helper: generate a URL-safe cryptographically secure 32-char random token
create or replace function public.generate_secure_invite_token()
returns text
language plpgsql
volatile
as $$
declare
  v_raw text;
begin
  v_raw := encode(gen_random_bytes(24), 'base64');
  v_raw := replace(replace(replace(v_raw, '+', '-'), '/', '_'), '=', '');
  return v_raw;
end;
$$;

-- Create or fetch an active invite link for a community or group chat.
-- Available to ANY active member/participant (not only admins).
create or replace function public.create_or_get_group_invite(
  p_target_type text,
  p_target_id text,
  p_force_new boolean default false,
  p_expires_in_days integer default 14
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_member boolean := false;
  v_existing public.group_invites%rowtype;
  v_token text;
  v_id text;
  v_expires_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_target_type not in ('community', 'group_chat') then
    raise exception 'Invalid group type';
  end if;

  if p_target_type = 'community' then
    select exists (
      select 1 from public.community_members
      where community_id = p_target_id and user_id = v_uid
    ) or exists (
      select 1 from public.communities
      where id = p_target_id and owner_id = v_uid
    ) into v_is_member;
  else
    select exists (
      select 1 from public.conversations c
      where c.id = p_target_id
        and v_uid = any(c.participant_ids)
        and (c.is_group or c.id like 'grp_%' or array_length(c.participant_ids, 1) > 2)
    ) into v_is_member;
  end if;

  if not v_is_member then
    raise exception 'You must be a member of this group to create an invite link';
  end if;

  if not coalesce(p_force_new, false) then
    select * into v_existing
    from public.group_invites
    where target_type = p_target_type
      and target_id = p_target_id
      and revoked_at is null
      and (expires_at is null or expires_at > now())
      and (max_uses is null or uses_count < max_uses)
    order by created_at desc
    limit 1;

    if found then
      return jsonb_build_object(
        'id', v_existing.id,
        'token', v_existing.token,
        'targetType', v_existing.target_type,
        'targetId', v_existing.target_id,
        'createdBy', v_existing.created_by,
        'expiresAt', v_existing.expires_at,
        'usesCount', v_existing.uses_count,
        'createdAt', v_existing.created_at
      );
    end if;
  else
    -- Revoke prior active invites for this group when regenerating a fresh link
    update public.group_invites
    set revoked_at = now()
    where target_type = p_target_type
      and target_id = p_target_id
      and revoked_at is null;
  end if;

  v_token := public.generate_secure_invite_token();
  v_id := 'inv_' || replace(gen_random_uuid()::text, '-', '');
  if p_expires_in_days is not null and p_expires_in_days > 0 then
    v_expires_at := now() + make_interval(days => least(365, p_expires_in_days));
  else
    v_expires_at := null;
  end if;

  insert into public.group_invites (
    id, token, target_type, target_id, created_by, expires_at
  ) values (
    v_id, v_token, p_target_type, p_target_id, v_uid, v_expires_at
  );

  return jsonb_build_object(
    'id', v_id,
    'token', v_token,
    'targetType', p_target_type,
    'targetId', p_target_id,
    'createdBy', v_uid,
    'expiresAt', v_expires_at,
    'usesCount', 0,
    'createdAt', now()
  );
end;
$$;

grant execute on function public.create_or_get_group_invite(text, text, boolean, integer) to authenticated;

-- Revoke an active invite link (any member of the group or invite creator)
create or replace function public.revoke_group_invite(
  p_invite_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.group_invites%rowtype;
  v_can_manage boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_inv
  from public.group_invites
  where id = p_invite_id;

  if not found then
    raise exception 'Invite link not found';
  end if;

  if v_inv.created_by = v_uid then
    v_can_manage := true;
  elsif v_inv.target_type = 'community' then
    select exists (
      select 1 from public.community_members
      where community_id = v_inv.target_id and user_id = v_uid
    ) into v_can_manage;
  else
    select exists (
      select 1 from public.conversations
      where id = v_inv.target_id and v_uid = any(participant_ids)
    ) into v_can_manage;
  end if;

  if not v_can_manage then
    raise exception 'You do not have permission to revoke this invite link';
  end if;

  update public.group_invites
  set revoked_at = now()
  where id = p_invite_id and revoked_at is null;

  return jsonb_build_object('revoked', true);
end;
$$;

grant execute on function public.revoke_group_invite(text) to authenticated;

-- Safe public/authenticated preview of a group invitation by token.
-- Never leaks internal private messages or unauthorized member details.
create or replace function public.get_group_invite_preview(
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.group_invites%rowtype;
  v_inviter_name text := 'A classmate';
  v_inviter_avatar text := '';
  v_comm public.communities%rowtype;
  v_conv public.conversations%rowtype;
  v_already_member boolean := false;
  v_member_count integer := 0;
  v_group_name text := '';
  v_group_avatar text := '';
begin
  if p_token is null or length(trim(p_token)) < 16 then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;

  select * into v_inv
  from public.group_invites
  where token = trim(p_token);

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;

  if v_inv.revoked_at is not null then
    return jsonb_build_object('valid', false, 'reason', 'revoked');
  end if;

  if v_inv.expires_at is not null and v_inv.expires_at <= now() then
    return jsonb_build_object('valid', false, 'reason', 'expired');
  end if;

  if v_inv.max_uses is not null and v_inv.uses_count >= v_inv.max_uses then
    return jsonb_build_object('valid', false, 'reason', 'exhausted');
  end if;

  select coalesce(display_name, 'A classmate'), coalesce(avatar_url, '')
  into v_inviter_name, v_inviter_avatar
  from public.profiles
  where id = v_inv.created_by;

  if v_inv.target_type = 'community' then
    select * into v_comm
    from public.communities
    where id = v_inv.target_id;

    if not found then
      return jsonb_build_object('valid', false, 'reason', 'group_deleted');
    end if;

    select count(*)::integer into v_member_count
    from public.community_members
    where community_id = v_comm.id;

    if v_uid is not null then
      select exists (
        select 1 from public.community_members
        where community_id = v_comm.id and user_id = v_uid
      ) into v_already_member;
    end if;

    return jsonb_build_object(
      'valid', true,
      'targetType', 'community',
      'targetId', case when v_already_member then v_comm.id else null end,
      'name', v_comm.name,
      'description', coalesce(v_comm.description, ''),
      'category', coalesce(v_comm.category, ''),
      'college', coalesce(v_comm.college, ''),
      'coverUrl', coalesce(v_comm.cover_url, ''),
      'memberCount', greatest(v_member_count, coalesce(v_comm.member_count, 0)),
      'isPrivate', coalesce(v_comm.is_private, false),
      'inviterName', v_inviter_name,
      'inviterAvatarUrl', v_inviter_avatar,
      'alreadyMember', v_already_member,
      'expiresAt', v_inv.expires_at
    );
  else
    select * into v_conv
    from public.conversations
    where id = v_inv.target_id;

    if not found then
      return jsonb_build_object('valid', false, 'reason', 'group_deleted');
    end if;

    v_group_name := coalesce(
      nullif(trim(v_conv.group_name), ''),
      nullif(trim(v_conv.participant_profiles -> '__group_meta' ->> 'name'), ''),
      'Campusly Group Chat'
    );
    v_group_avatar := coalesce(
      nullif(trim(v_conv.group_avatar_url), ''),
      nullif(trim(v_conv.participant_profiles -> '__group_meta' ->> 'avatarUrl'), ''),
      ''
    );
    v_member_count := coalesce(array_length(v_conv.participant_ids, 1), 0);

    if v_uid is not null then
      v_already_member := (v_uid = any(v_conv.participant_ids));
    end if;

    return jsonb_build_object(
      'valid', true,
      'targetType', 'group_chat',
      'targetId', case when v_already_member then v_conv.id else null end,
      'name', v_group_name,
      'description', 'Real-time student group chat on Campusly',
      'category', 'Group Chat',
      'college', '',
      'coverUrl', v_group_avatar,
      'memberCount', v_member_count,
      'isPrivate', true,
      'inviterName', v_inviter_name,
      'inviterAvatarUrl', v_inviter_avatar,
      'alreadyMember', v_already_member,
      'expiresAt', v_inv.expires_at
    );
  end if;
end;
$$;

grant execute on function public.get_group_invite_preview(text) to anon, authenticated;

-- Accept a valid group invite token (authenticated users only).
-- Prevents duplicate membership and safely authorizes joining private communities or group chats.
create or replace function public.accept_group_invite(
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.group_invites%rowtype;
  v_prof public.profiles%rowtype;
  v_comm public.communities%rowtype;
  v_conv public.conversations%rowtype;
  v_already_member boolean := false;
  v_member_count integer := 0;
  v_next_ids uuid[];
  v_next_profiles jsonb;
  v_next_unread jsonb;
  v_group_name text := '';
begin
  if v_uid is null then
    raise exception 'Please sign in to join this group';
  end if;

  if p_token is null or length(trim(p_token)) < 16 then
    raise exception 'Invalid invitation link';
  end if;

  select * into v_inv
  from public.group_invites
  where token = trim(p_token)
  for update;

  if not found then
    raise exception 'This invitation link is invalid or no longer exists';
  end if;

  if v_inv.revoked_at is not null then
    raise exception 'This invitation link has been revoked';
  end if;

  if v_inv.expires_at is not null and v_inv.expires_at <= now() then
    raise exception 'This invitation link has expired';
  end if;

  if v_inv.max_uses is not null and v_inv.uses_count >= v_inv.max_uses then
    raise exception 'This invitation link has reached its usage limit';
  end if;

  select * into v_prof
  from public.profiles
  where id = v_uid;

  if not found then
    raise exception 'Complete your Campusly profile before joining';
  end if;

  if v_inv.target_type = 'community' then
    select * into v_comm
    from public.communities
    where id = v_inv.target_id;

    if not found then
      raise exception 'This community no longer exists';
    end if;

    select exists (
      select 1 from public.community_members
      where community_id = v_comm.id and user_id = v_uid
    ) into v_already_member;

    if v_already_member then
      return jsonb_build_object(
        'joined', false,
        'alreadyMember', true,
        'targetType', 'community',
        'targetId', v_comm.id,
        'name', v_comm.name
      );
    end if;

    insert into public.community_members (
      community_id, user_id, role, display_name, username, avatar_url
    ) values (
      v_comm.id,
      v_uid,
      'member',
      coalesce(v_prof.display_name, 'Campus Student'),
      coalesce(v_prof.username, ''),
      coalesce(v_prof.avatar_url, '')
    )
    on conflict (community_id, user_id) do nothing;

    select count(*)::integer into v_member_count
    from public.community_members
    where community_id = v_comm.id;

    update public.communities
    set member_count = v_member_count, updated_at = now()
    where id = v_comm.id;

    update public.group_invites
    set uses_count = uses_count + 1
    where id = v_inv.id;

    return jsonb_build_object(
      'joined', true,
      'alreadyMember', false,
      'targetType', 'community',
      'targetId', v_comm.id,
      'name', v_comm.name
    );
  else
    select * into v_conv
    from public.conversations
    where id = v_inv.target_id
    for update;

    if not found then
      raise exception 'This group chat no longer exists';
    end if;

    v_group_name := coalesce(
      nullif(trim(v_conv.group_name), ''),
      nullif(trim(v_conv.participant_profiles -> '__group_meta' ->> 'name'), ''),
      'Group Chat'
    );

    if v_uid = any(v_conv.participant_ids) then
      return jsonb_build_object(
        'joined', false,
        'alreadyMember', true,
        'targetType', 'group_chat',
        'targetId', v_conv.id,
        'name', v_group_name
      );
    end if;

    v_next_ids := array_append(v_conv.participant_ids, v_uid);
    v_next_profiles := coalesce(v_conv.participant_profiles, '{}'::jsonb) || jsonb_build_object(
      v_uid::text,
      jsonb_build_object(
        'displayName', coalesce(v_prof.display_name, 'Campus Student'),
        'username', coalesce(v_prof.username, ''),
        'avatarUrl', coalesce(v_prof.avatar_url, '')
      )
    );
    v_next_unread := coalesce(v_conv.unread_counts, '{}'::jsonb) || jsonb_build_object(v_uid::text, 0);

    update public.conversations
    set
      participant_ids = v_next_ids,
      participant_profiles = v_next_profiles,
      unread_counts = v_next_unread,
      last_message_text = coalesce(v_prof.display_name, 'A student') || ' joined via invite link',
      last_message_sender_id = v_uid,
      last_message_at = now(),
      updated_at = now()
    where id = v_conv.id;

    update public.group_invites
    set uses_count = uses_count + 1
    where id = v_inv.id;

    return jsonb_build_object(
      'joined', true,
      'alreadyMember', false,
      'targetType', 'group_chat',
      'targetId', v_conv.id,
      'name', v_group_name
    );
  end if;
end;
$$;

grant execute on function public.accept_group_invite(text) to authenticated;

-- Allow members of private communities to view communities they belong to
drop policy if exists "communities_select_member_private" on public.communities;
create policy "communities_select_member_private" on public.communities
  for select to authenticated
  using (
    not is_private
    or owner_id = auth.uid()
    or exists (
      select 1 from public.community_members cm
      where cm.community_id = communities.id and cm.user_id = auth.uid()
    )
  );

-- ============================================================================
-- 2. Structured @Mentions Support (Posts, Comments, Messages, Study Rooms)
-- ============================================================================

alter table public.posts
  add column if not exists mentions jsonb not null default '[]'::jsonb;

alter table public.post_comments
  add column if not exists mentions jsonb not null default '[]'::jsonb;

alter table public.direct_messages
  add column if not exists mentions jsonb not null default '[]'::jsonb;

alter table public.study_room_messages
  add column if not exists mentions jsonb not null default '[]'::jsonb;

create table if not exists public.content_mentions (
  id text primary key,
  content_type text not null check (content_type in ('post', 'comment', 'message', 'study_message')),
  content_id text not null,
  parent_post_id text,
  conversation_id text,
  author_id uuid not null references public.profiles(id) on delete cascade,
  mentioned_user_id uuid not null references public.profiles(id) on delete cascade,
  mentioned_username text not null,
  created_at timestamptz not null default now(),
  unique (content_type, content_id, mentioned_user_id)
);

create index if not exists idx_content_mentions_mentioned_user
  on public.content_mentions (mentioned_user_id, created_at desc);

create index if not exists idx_content_mentions_content
  on public.content_mentions (content_type, content_id);

alter table public.content_mentions enable row level security;

drop policy if exists "content_mentions_select_auth" on public.content_mentions;
create policy "content_mentions_select_auth" on public.content_mentions
  for select to authenticated
  using (true);

drop policy if exists "content_mentions_insert_author" on public.content_mentions;
create policy "content_mentions_insert_author" on public.content_mentions
  for insert to authenticated
  with check (author_id = auth.uid());

drop policy if exists "content_mentions_delete_author" on public.content_mentions;
create policy "content_mentions_delete_author" on public.content_mentions
  for delete to authenticated
  using (author_id = auth.uid());

-- ============================================================================
-- 3. Ensure notifications.type check constraint (if present) accepts 'mention'
-- ============================================================================
do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.notifications drop constraint if exists %I', v_constraint);
  end loop;
end $$;
