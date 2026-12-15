-- ============================================================================
-- Campusly — Phase 2 Backward-Compatible Migration
--
-- Safe to run on an existing Campusly Supabase database WITHOUT resetting
-- or overwriting existing profiles, posts, messages, or communities.
--
-- Includes:
--   1. Comment Likes table with UNIQUE(comment_id, user_id) + atomic toggle RPC
--   2. Stories, Story Views (unique per viewer), Story Reactions (unique per user)
--   3. 24-hour Instagram-style Notes with privacy + expiration RLS
--   4. Enhanced Direct Messages (replies, attachments, reactions, edit/delete)
--      + Per-user conversation pin & mute preferences
--   5. Web Push Subscriptions table (VAPID endpoints + category prefs)
--   6. Scheduled expiration cleanup helper + Realtime publication + Grants
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Comment Likes — Database-Level Duplicate Prevention & Reconciliation
-- ----------------------------------------------------------------------------

create table if not exists public.comment_likes (
  comment_id text not null references public.post_comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists idx_comment_likes_user on public.comment_likes (user_id);

-- Safely reconcile any previously inflated comment like counts to match actual records
update public.post_comments c
set likes_count = coalesce((
  select count(*)::int from public.comment_likes cl where cl.comment_id = c.id
), 0)
where c.likes_count <> coalesce((
  select count(*)::int from public.comment_likes cl where cl.comment_id = c.id
), 0);

create or replace function public.sync_comment_likes_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comment_id text;
begin
  v_comment_id := coalesce(new.comment_id, old.comment_id);
  update public.post_comments
  set likes_count = (select count(*)::int from public.comment_likes where comment_id = v_comment_id),
      updated_at = now()
  where id = v_comment_id;
  return null;
end;
$$;

drop trigger if exists trg_sync_comment_likes on public.comment_likes;
create trigger trg_sync_comment_likes
  after insert or delete on public.comment_likes
  for each row execute function public.sync_comment_likes_count();

-- Atomic, concurrency-safe toggle RPC (prevents double likes under rapid/concurrent clicks)
create or replace function public.toggle_comment_like(p_comment_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
  v_liked boolean;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if not exists (select 1 from public.post_comments where id = p_comment_id) then
    raise exception 'Comment not found.';
  end if;

  -- Serialize concurrent toggles by the same user on the same comment
  perform pg_advisory_xact_lock(hashtext(v_uid::text || ':cmt:' || p_comment_id));

  delete from public.comment_likes
  where comment_id = p_comment_id and user_id = v_uid;
  get diagnostics v_deleted = row_count;

  if v_deleted > 0 then
    v_liked := false;
  else
    insert into public.comment_likes (comment_id, user_id)
    values (p_comment_id, v_uid)
    on conflict (comment_id, user_id) do nothing;
    v_liked := true;
  end if;

  select count(*)::int into v_count
  from public.comment_likes
  where comment_id = p_comment_id;

  return jsonb_build_object('liked', v_liked, 'likesCount', v_count);
end;
$$;

-- Keep legacy like_comment RPC signature delegating safely to toggle_comment_like
create or replace function public.like_comment(p_comment_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.toggle_comment_like(p_comment_id);
end;
$$;

alter table public.comment_likes enable row level security;

drop policy if exists "comment_likes_select_auth" on public.comment_likes;
create policy "comment_likes_select_auth" on public.comment_likes
  for select to authenticated using (true);

drop policy if exists "comment_likes_insert_own" on public.comment_likes;
create policy "comment_likes_insert_own" on public.comment_likes
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "comment_likes_delete_own" on public.comment_likes;
create policy "comment_likes_delete_own" on public.comment_likes
  for delete to authenticated using (user_id = auth.uid());

-- Ensure unique constraints exist on other social interaction tables (safe idempotent check)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'follows_follower_target_unique'
  ) and not exists (
    select 1 from pg_constraint
    where conrelid = 'public.follows'::regclass and contype = 'u'
  ) then
    alter table public.follows add constraint follows_follower_target_unique unique (follower_id, target_id);
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Stories, Story Views & Story Reactions (24-Hour Expiration + Privacy)
-- ----------------------------------------------------------------------------

create table if not exists public.stories (
  id text primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_username text not null,
  author_display_name text not null,
  author_avatar_url text not null default '',
  media_url text not null,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  caption text not null default '' check (char_length(caption) <= 220),
  privacy text not null default 'everyone' check (privacy in ('everyone', 'followers')),
  views_count integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index if not exists idx_stories_expires_created on public.stories (expires_at desc, created_at asc);
create index if not exists idx_stories_author on public.stories (author_id, created_at desc);

create table if not exists public.story_views (
  story_id text not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewer_name text not null default '',
  viewer_username text not null default '',
  viewer_avatar_url text not null default '',
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

create index if not exists idx_story_views_viewer on public.story_views (viewer_id);

create table if not exists public.story_reactions (
  story_id text not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 12),
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create or replace function public.sync_story_views_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_story_id text;
begin
  v_story_id := coalesce(new.story_id, old.story_id);
  update public.stories
  set views_count = (
    select count(*)::int from public.story_views sv
    where sv.story_id = v_story_id
      and sv.viewer_id <> public.stories.author_id
  )
  where id = v_story_id;
  return null;
end;
$$;

drop trigger if exists trg_sync_story_views on public.story_views;
create trigger trg_sync_story_views
  after insert or delete on public.story_views
  for each row execute function public.sync_story_views_count();

alter table public.stories enable row level security;
alter table public.story_views enable row level security;
alter table public.story_reactions enable row level security;

-- Helper visibility check matching Campusly's profile & follower privacy rules
create or replace function public.can_view_ephemeral_content(p_author_id uuid, p_privacy text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_author_id = auth.uid()
    or (
      p_privacy = 'everyone'
      and exists (
        select 1 from public.profiles pr
        where pr.id = p_author_id and pr.is_private = false
      )
    )
    or exists (
      select 1 from public.follows f
      where f.follower_id = auth.uid()
        and f.target_id = p_author_id
        and f.status = 'accepted'
    );
$$;

drop policy if exists "stories_select_active_visible" on public.stories;
create policy "stories_select_active_visible" on public.stories
  for select to authenticated
  using (
    expires_at > now()
    and public.can_view_ephemeral_content(author_id, privacy)
  );

drop policy if exists "stories_insert_own" on public.stories;
create policy "stories_insert_own" on public.stories
  for insert to authenticated
  with check (author_id = auth.uid());

drop policy if exists "stories_delete_own" on public.stories;
create policy "stories_delete_own" on public.stories
  for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists "story_views_select_own_or_author" on public.story_views;
create policy "story_views_select_own_or_author" on public.story_views
  for select to authenticated
  using (
    viewer_id = auth.uid()
    or exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  );

drop policy if exists "story_views_insert_self" on public.story_views;
create policy "story_views_insert_self" on public.story_views
  for insert to authenticated
  with check (viewer_id = auth.uid());

drop policy if exists "story_reactions_select_auth" on public.story_reactions;
create policy "story_reactions_select_auth" on public.story_reactions
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.stories s
      where s.id = story_id and s.author_id = auth.uid()
    )
  );

drop policy if exists "story_reactions_write_own" on public.story_reactions;
create policy "story_reactions_write_own" on public.story_reactions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 3. Instagram-Style 24-Hour Notes
-- ----------------------------------------------------------------------------

create table if not exists public.notes (
  id text primary key,
  author_id uuid not null unique references public.profiles(id) on delete cascade,
  author_username text not null,
  author_display_name text not null,
  author_avatar_url text not null default '',
  content text not null check (char_length(trim(content)) between 1 and 60),
  privacy text not null default 'everyone' check (privacy in ('everyone', 'followers')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index if not exists idx_notes_expires_created on public.notes (expires_at desc, created_at desc);

alter table public.notes enable row level security;

drop policy if exists "notes_select_active_visible" on public.notes;
create policy "notes_select_active_visible" on public.notes
  for select to authenticated
  using (
    expires_at > now()
    and public.can_view_ephemeral_content(author_id, privacy)
  );

drop policy if exists "notes_insert_own" on public.notes;
create policy "notes_insert_own" on public.notes
  for insert to authenticated
  with check (author_id = auth.uid());

drop policy if exists "notes_update_own" on public.notes;
create policy "notes_update_own" on public.notes
  for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());

drop policy if exists "notes_delete_own" on public.notes;
create policy "notes_delete_own" on public.notes
  for delete to authenticated
  using (author_id = auth.uid());

-- Scheduled cleanup function (call via pg_cron or Supabase Scheduled Edge Function)
create or replace function public.cleanup_expired_ephemeral_content()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stories integer := 0;
  v_notes integer := 0;
begin
  delete from public.stories where expires_at <= now();
  get diagnostics v_stories = row_count;

  delete from public.notes where expires_at <= now();
  get diagnostics v_notes = row_count;

  return jsonb_build_object('deletedStories', v_stories, 'deletedNotes', v_notes);
end;
$$;

-- Optional: if pg_cron extension is enabled in your Supabase project, uncomment to auto-purge hourly:
-- select cron.schedule('campusly-ephemeral-cleanup', '0 * * * *', $$select public.cleanup_expired_ephemeral_content();$$);

-- ----------------------------------------------------------------------------
-- 4. Enhanced Direct Messaging Columns, Reactions RPC & Conversation Prefs
-- ----------------------------------------------------------------------------

alter table public.direct_messages add column if not exists reply_to_id text;
alter table public.direct_messages add column if not exists reply_to_text text not null default '';
alter table public.direct_messages add column if not exists reply_to_sender_name text not null default '';
alter table public.direct_messages add column if not exists file_url text not null default '';
alter table public.direct_messages add column if not exists file_name text not null default '';
alter table public.direct_messages add column if not exists file_size integer not null default 0;
alter table public.direct_messages add column if not exists file_type text not null default '';
alter table public.direct_messages add column if not exists reactions jsonb not null default '{}'::jsonb;
alter table public.direct_messages add column if not exists is_edited boolean not null default false;
alter table public.direct_messages add column if not exists is_deleted boolean not null default false;
alter table public.direct_messages add column if not exists updated_at timestamptz not null default now();

drop policy if exists "direct_messages_update_sender" on public.direct_messages;
create policy "direct_messages_update_sender" on public.direct_messages
  for update to authenticated
  using (sender_id = auth.uid())
  with check (sender_id = auth.uid());

drop policy if exists "direct_messages_delete_sender" on public.direct_messages;
create policy "direct_messages_delete_sender" on public.direct_messages
  for delete to authenticated
  using (sender_id = auth.uid());

-- Atomic message reaction toggle (any conversation participant can react safely)
create or replace function public.toggle_message_reaction(p_message_id text, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_conv_id text;
  v_reactions jsonb;
  v_existing text;
  v_next jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if p_emoji is null or char_length(trim(p_emoji)) = 0 or char_length(p_emoji) > 12 then
    raise exception 'Invalid emoji.';
  end if;

  select conversation_id, coalesce(reactions, '{}'::jsonb)
  into v_conv_id, v_reactions
  from public.direct_messages
  where id = p_message_id
  for update;

  if v_conv_id is null then
    raise exception 'Message not found.';
  end if;

  if not exists (
    select 1 from public.conversations
    where id = v_conv_id and v_uid = any(participant_ids)
  ) then
    raise exception 'Not a participant in this conversation.';
  end if;

  v_existing := v_reactions ->> v_uid::text;
  if v_existing = p_emoji then
    v_next := v_reactions - v_uid::text;
  else
    v_next := jsonb_set(v_reactions, array[v_uid::text], to_jsonb(p_emoji), true);
  end if;

  update public.direct_messages
  set reactions = v_next,
      updated_at = now()
  where id = p_message_id;

  return v_next;
end;
$$;

-- Per-user pinned & muted conversation settings
create table if not exists public.conversation_user_prefs (
  conversation_id text not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_pinned boolean not null default false,
  is_muted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

alter table public.conversation_user_prefs enable row level security;

drop policy if exists "conv_prefs_all_own" on public.conversation_user_prefs;
create policy "conv_prefs_all_own" on public.conversation_user_prefs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 5. Web Push Subscriptions (VAPID Background Push Delivery)
-- ----------------------------------------------------------------------------

alter table public.user_private_settings
  add column if not exists push_notifications boolean not null default true;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  notify_messages boolean not null default true,
  notify_social boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_all_own" on public.push_subscriptions;
create policy "push_subscriptions_all_own" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 6. Grants, Realtime Publication & PostgREST Schema Cache Reload
-- ----------------------------------------------------------------------------

grant select, insert, update, delete on
  public.comment_likes,
  public.stories,
  public.story_views,
  public.story_reactions,
  public.notes,
  public.conversation_user_prefs,
  public.push_subscriptions
  to authenticated;

grant all on
  public.comment_likes,
  public.stories,
  public.story_views,
  public.story_reactions,
  public.notes,
  public.conversation_user_prefs,
  public.push_subscriptions
  to service_role;

grant execute on function public.toggle_comment_like(text) to authenticated;
grant execute on function public.like_comment(text) to authenticated;
grant execute on function public.toggle_message_reaction(text, text) to authenticated;
grant execute on function public.can_view_ephemeral_content(uuid, text) to authenticated;
grant execute on function public.cleanup_expired_ephemeral_content() to service_role;

do $$
declare
  tbl text;
  phase2_realtime_tables text[] := array[
    'comment_likes',
    'stories',
    'story_views',
    'story_reactions',
    'notes',
    'conversation_user_prefs'
  ];
begin
  foreach tbl in array phase2_realtime_tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
