-- ============================================================================
-- Campusly — Complete Supabase PostgreSQL Schema, RLS Policies, Triggers,
-- Atomic RPCs, Realtime Publication & Storage Bucket
--
-- Paste this entire file into Supabase Dashboard → SQL Editor and click Run.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_.]{3,28}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  avatar_url text not null default '',
  cover_url text not null default '',
  bio text not null default '',
  college text not null default '',
  department text not null default '',
  course text not null default '',
  academic_year text not null default '',
  interests text[] not null default '{}',
  is_private boolean not null default false,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_private_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email text not null default '',
  theme text not null default 'light' check (theme in ('light', 'dark', 'system')),
  email_notifications boolean not null default true,
  dm_privacy text not null default 'everyone' check (dm_privacy in ('everyone', 'following')),
  blocked_user_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists public.follows (
  id text primary key,
  follower_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (follower_id, target_id),
  check (follower_id <> target_id)
);

create table if not exists public.communities (
  id text primary key,
  name text not null check (char_length(name) between 2 and 80),
  description text not null check (char_length(description) between 4 and 500),
  category text not null,
  college text not null default '',
  cover_url text not null default '',
  is_private boolean not null default false,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  member_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.community_members (
  community_id text not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'moderator', 'member')),
  display_name text not null,
  username text not null,
  avatar_url text not null default '',
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);

create table if not exists public.posts (
  id text primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_username text not null,
  author_display_name text not null,
  author_avatar_url text not null default '',
  author_college text not null default '',
  community_id text references public.communities(id) on delete set null,
  community_name text,
  feed_scope text not null default 'public' check (feed_scope in ('public', 'campus', 'community')),
  type text not null default 'text' check (type in ('text', 'image', 'link', 'poll')),
  content text not null check (char_length(content) between 1 and 2000),
  image_urls text[] not null default '{}',
  link_url text not null default '',
  link_title text not null default '',
  poll_options jsonb not null default '[]'::jsonb,
  poll_total_votes integer not null default 0,
  reaction_counts jsonb not null default '{"like":0,"love":0,"haha":0,"wow":0,"sad":0,"celebrate":0}'::jsonb,
  comments_count integer not null default 0,
  is_edited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.post_reactions (
  post_id text not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('like', 'love', 'haha', 'wow', 'sad', 'celebrate')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.poll_votes (
  post_id text not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_id text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.bookmarks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id text not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.post_comments (
  id text primary key,
  post_id text not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_username text not null,
  author_display_name text not null,
  author_avatar_url text not null default '',
  parent_id text,
  depth integer not null default 0 check (depth between 0 and 2),
  content text not null check (char_length(content) between 1 and 1000),
  likes_count integer not null default 0,
  is_edited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id text primary key,
  participant_ids uuid[] not null,
  participant_profiles jsonb not null default '{}'::jsonb,
  last_message_text text not null default '',
  last_message_sender_id uuid,
  last_message_at timestamptz,
  unread_counts jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.direct_messages (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  text text not null default '',
  image_url text not null default '',
  read_by uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  actor_name text not null,
  actor_username text not null,
  actor_avatar_url text not null default '',
  type text not null,
  title text not null,
  body text not null,
  target_type text not null,
  target_id text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.study_spaces (
  id text primary key,
  subject text not null,
  course_code text not null default '',
  title text not null,
  description text not null default '',
  college text not null default '',
  creator_id uuid not null references public.profiles(id) on delete cascade,
  creator_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.study_resources (
  id text primary key,
  space_id text not null references public.study_spaces(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null,
  title text not null,
  description text not null default '',
  type text not null check (type in ('notes', 'guide', 'past_paper', 'link')),
  topic text not null default '',
  url text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.study_questions (
  id text primary key,
  space_id text not null references public.study_spaces(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null,
  title text not null,
  body text not null,
  resolved boolean not null default false,
  answers_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.study_answers (
  id text primary key,
  space_id text not null references public.study_spaces(id) on delete cascade,
  question_id text not null references public.study_questions(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null,
  body text not null,
  is_accepted boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.study_room_messages (
  id text primary key,
  space_id text not null references public.study_spaces(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null,
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.opportunities (
  id text primary key,
  title text not null,
  organization text not null,
  category text not null,
  description text not null,
  eligibility text not null default '',
  deadline text not null default '',
  apply_url text not null default '',
  location text not null default 'Remote',
  is_remote boolean not null default true,
  is_sample_listing boolean not null default false,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.saved_opportunities (
  user_id uuid not null references public.profiles(id) on delete cascade,
  opportunity_id text not null references public.opportunities(id) on delete cascade,
  status text not null check (status in ('saved', 'applied', 'interviewing', 'accepted')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, opportunity_id)
);

create table if not exists public.campus_events (
  id text primary key,
  title text not null,
  description text not null default '',
  category text not null,
  college text not null default '',
  location text not null default '',
  is_virtual boolean not null default false,
  starts_at text not null,
  ends_at text not null default '',
  organizer_id uuid not null references public.profiles(id) on delete cascade,
  organizer_name text not null,
  community_id text references public.communities(id) on delete set null,
  rsvp_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.event_rsvps (
  event_id text not null references public.campus_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  display_name text not null,
  status text not null default 'going' check (status in ('going', 'interested')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table if not exists public.reports (
  id text primary key,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'user', 'comment', 'community')),
  target_id text not null,
  reason text not null,
  details text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. Helpful Indexes
-- ----------------------------------------------------------------------------

create index if not exists idx_posts_created_at on public.posts (created_at desc);
create index if not exists idx_posts_author_id on public.posts (author_id);
create index if not exists idx_posts_community_id on public.posts (community_id);
create index if not exists idx_post_comments_post_id on public.post_comments (post_id, created_at asc);
create index if not exists idx_follows_follower on public.follows (follower_id);
create index if not exists idx_follows_target on public.follows (target_id);
create index if not exists idx_conversations_participants on public.conversations using gin (participant_ids);
create index if not exists idx_direct_messages_conv_created on public.direct_messages (conversation_id, created_at desc);
create index if not exists idx_notifications_recipient on public.notifications (recipient_id, created_at desc);
create index if not exists idx_study_resources_space on public.study_resources (space_id, created_at desc);
create index if not exists idx_study_questions_space on public.study_questions (space_id, created_at desc);
create index if not exists idx_study_answers_question on public.study_answers (question_id, created_at asc);
create index if not exists idx_study_room_messages_space on public.study_room_messages (space_id, created_at asc);

-- ----------------------------------------------------------------------------
-- 3. Automated Profile Bootstrap, Counter Triggers & Atomic RPC Functions
-- ----------------------------------------------------------------------------

-- Auto-create profile + private settings when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_username text;
  clean_username text;
  final_username text;
  raw_display_name text;
begin
  raw_display_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(split_part(coalesce(new.email, ''), '@', 1)), ''),
    'Campus Student'
  );
  raw_username := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    split_part(coalesce(new.email, ''), '@', 1),
    'student'
  );
  clean_username := left(regexp_replace(lower(raw_username), '[^a-z0-9_.]', '', 'g'), 28);
  if char_length(clean_username) < 3 then
    clean_username := 'student_' || left(replace(new.id::text, '-', ''), 6);
  end if;

  final_username := clean_username;
  if exists (select 1 from public.profiles where username = final_username) then
    final_username := left(clean_username, 20) || '_' || left(replace(new.id::text, '-', ''), 6);
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, final_username, left(raw_display_name, 80))
  on conflict (id) do nothing;

  insert into public.user_private_settings (user_id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Recalculate posts.reaction_counts when post_reactions changes
create or replace function public.sync_post_reaction_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post_id text;
  v_counts jsonb;
begin
  v_post_id := coalesce(new.post_id, old.post_id);
  select jsonb_build_object(
    'like', coalesce(sum((type = 'like')::int), 0),
    'love', coalesce(sum((type = 'love')::int), 0),
    'haha', coalesce(sum((type = 'haha')::int), 0),
    'wow', coalesce(sum((type = 'wow')::int), 0),
    'sad', coalesce(sum((type = 'sad')::int), 0),
    'celebrate', coalesce(sum((type = 'celebrate')::int), 0)
  )
  into v_counts
  from public.post_reactions
  where post_id = v_post_id;

  update public.posts
  set reaction_counts = coalesce(v_counts, '{"like":0,"love":0,"haha":0,"wow":0,"sad":0,"celebrate":0}'::jsonb),
      updated_at = now()
  where id = v_post_id;

  return null;
end;
$$;

drop trigger if exists trg_sync_post_reactions on public.post_reactions;
create trigger trg_sync_post_reactions
  after insert or update or delete on public.post_reactions
  for each row execute function public.sync_post_reaction_counts();

-- Maintain posts.comments_count
create or replace function public.sync_post_comments_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post_id text;
begin
  v_post_id := coalesce(new.post_id, old.post_id);
  update public.posts
  set comments_count = (select count(*) from public.post_comments where post_id = v_post_id),
      updated_at = now()
  where id = v_post_id;
  return null;
end;
$$;

drop trigger if exists trg_sync_post_comments on public.post_comments;
create trigger trg_sync_post_comments
  after insert or delete on public.post_comments
  for each row execute function public.sync_post_comments_count();

-- Maintain communities.member_count
create or replace function public.sync_community_member_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comm_id text;
begin
  v_comm_id := coalesce(new.community_id, old.community_id);
  update public.communities
  set member_count = (select count(*) from public.community_members where community_id = v_comm_id),
      updated_at = now()
  where id = v_comm_id;
  return null;
end;
$$;

drop trigger if exists trg_sync_community_members on public.community_members;
create trigger trg_sync_community_members
  after insert or delete on public.community_members
  for each row execute function public.sync_community_member_count();

-- Maintain campus_events.rsvp_count
create or replace function public.sync_event_rsvp_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_id text;
begin
  v_event_id := coalesce(new.event_id, old.event_id);
  update public.campus_events
  set rsvp_count = (select count(*) from public.event_rsvps where event_id = v_event_id)
  where id = v_event_id;
  return null;
end;
$$;

drop trigger if exists trg_sync_event_rsvps on public.event_rsvps;
create trigger trg_sync_event_rsvps
  after insert or delete on public.event_rsvps
  for each row execute function public.sync_event_rsvp_count();

-- Maintain study_questions.answers_count
create or replace function public.sync_study_answers_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_q_id text;
begin
  v_q_id := coalesce(new.question_id, old.question_id);
  update public.study_questions
  set answers_count = (select count(*) from public.study_answers where question_id = v_q_id)
  where id = v_q_id;
  return null;
end;
$$;

drop trigger if exists trg_sync_study_answers on public.study_answers;
create trigger trg_sync_study_answers
  after insert or delete on public.study_answers
  for each row execute function public.sync_study_answers_count();

-- Atomic poll vote RPC (prevents duplicate votes & safely updates poll_options)
create or replace function public.cast_poll_vote(p_post_id text, p_option_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_options jsonb;
  v_updated jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if exists (select 1 from public.poll_votes where post_id = p_post_id and user_id = v_uid) then
    raise exception 'You have already voted in this poll.';
  end if;

  select poll_options into v_options from public.posts where id = p_post_id for update;
  if v_options is null then
    raise exception 'Post not found.';
  end if;

  insert into public.poll_votes (post_id, user_id, option_id)
  values (p_post_id, v_uid, p_option_id);

  select coalesce(jsonb_agg(
    case
      when elem->>'id' = p_option_id then
        jsonb_set(elem, '{votes}', to_jsonb(coalesce((elem->>'votes')::int, 0) + 1))
      else elem
    end
  ), '[]'::jsonb)
  into v_updated
  from jsonb_array_elements(v_options) as elem;

  update public.posts
  set poll_options = v_updated,
      poll_total_votes = poll_total_votes + 1,
      updated_at = now()
  where id = p_post_id;
end;
$$;

-- Safe comment like increment RPC
create or replace function public.like_comment(p_comment_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  update public.post_comments
  set likes_count = likes_count + 1,
      updated_at = now()
  where id = p_comment_id;
end;
$$;

-- Accept study answer RPC (only question author can accept)
create or replace function public.accept_study_answer(p_question_id text, p_answer_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select author_id into v_author from public.study_questions where id = p_question_id;
  if v_author is null or v_author <> auth.uid() then
    raise exception 'Only the question author can accept an answer.';
  end if;

  update public.study_answers
  set is_accepted = (id = p_answer_id)
  where question_id = p_question_id;

  update public.study_questions
  set resolved = true
  where id = p_question_id;
end;
$$;

-- Atomic conversation read marker RPC
create or replace function public.mark_conversation_read(p_conversation_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if not exists (
    select 1 from public.conversations
    where id = p_conversation_id and v_uid = any(participant_ids)
  ) then
    raise exception 'Not a participant in this conversation.';
  end if;

  update public.conversations
  set unread_counts = jsonb_set(coalesce(unread_counts, '{}'::jsonb), array[v_uid::text], '0'::jsonb, true),
      updated_at = now()
  where id = p_conversation_id;

  update public.direct_messages
  set read_by = array_append(read_by, v_uid)
  where conversation_id = p_conversation_id
    and sender_id <> v_uid
    and not (v_uid = any(read_by));
end;
$$;

-- Delete own account cleanly (cascades through profiles and deletes auth.users row)
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS) Policies
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.user_private_settings enable row level security;
alter table public.follows enable row level security;
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.posts enable row level security;
alter table public.post_reactions enable row level security;
alter table public.poll_votes enable row level security;
alter table public.bookmarks enable row level security;
alter table public.post_comments enable row level security;
alter table public.conversations enable row level security;
alter table public.direct_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.study_spaces enable row level security;
alter table public.study_resources enable row level security;
alter table public.study_questions enable row level security;
alter table public.study_answers enable row level security;
alter table public.study_room_messages enable row level security;
alter table public.opportunities enable row level security;
alter table public.saved_opportunities enable row level security;
alter table public.campus_events enable row level security;
alter table public.event_rsvps enable row level security;
alter table public.reports enable row level security;

-- Profiles
drop policy if exists "profiles_select_auth" on public.profiles;
create policy "profiles_select_auth" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using (auth.uid() = id);

-- User Private Settings (strictly owner-only)
drop policy if exists "settings_all_own" on public.user_private_settings;
create policy "settings_all_own" on public.user_private_settings
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Follows
drop policy if exists "follows_select_visible" on public.follows;
create policy "follows_select_visible" on public.follows
  for select to authenticated
  using (status = 'accepted' or follower_id = auth.uid() or target_id = auth.uid());

drop policy if exists "follows_insert_own" on public.follows;
create policy "follows_insert_own" on public.follows
  for insert to authenticated with check (follower_id = auth.uid());

drop policy if exists "follows_update_target" on public.follows;
create policy "follows_update_target" on public.follows
  for update to authenticated
  using (target_id = auth.uid())
  with check (target_id = auth.uid());

drop policy if exists "follows_delete_participant" on public.follows;
create policy "follows_delete_participant" on public.follows
  for delete to authenticated
  using (follower_id = auth.uid() or target_id = auth.uid());

-- Communities
drop policy if exists "communities_select_auth" on public.communities;
create policy "communities_select_auth" on public.communities
  for select to authenticated using (not is_private or owner_id = auth.uid());

drop policy if exists "communities_insert_own" on public.communities;
create policy "communities_insert_own" on public.communities
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "communities_update_owner" on public.communities;
create policy "communities_update_owner" on public.communities
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "communities_delete_owner" on public.communities;
create policy "communities_delete_owner" on public.communities
  for delete to authenticated using (owner_id = auth.uid());

-- Community Members
drop policy if exists "community_members_select_auth" on public.community_members;
create policy "community_members_select_auth" on public.community_members
  for select to authenticated using (true);

drop policy if exists "community_members_insert_self" on public.community_members;
create policy "community_members_insert_self" on public.community_members
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "community_members_update_owner" on public.community_members;
create policy "community_members_update_owner" on public.community_members
  for update to authenticated
  using (
    exists (
      select 1 from public.communities c
      where c.id = community_id and c.owner_id = auth.uid()
    )
  );

drop policy if exists "community_members_delete_self_or_owner" on public.community_members;
create policy "community_members_delete_self_or_owner" on public.community_members
  for delete to authenticated
  using (
    user_id = auth.uid() or exists (
      select 1 from public.communities c
      where c.id = community_id and c.owner_id = auth.uid()
    )
  );

-- Posts
drop policy if exists "posts_select_auth" on public.posts;
create policy "posts_select_auth" on public.posts
  for select to authenticated using (true);

drop policy if exists "posts_insert_own" on public.posts;
create policy "posts_insert_own" on public.posts
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "posts_update_own" on public.posts;
create policy "posts_update_own" on public.posts
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "posts_delete_own" on public.posts;
create policy "posts_delete_own" on public.posts
  for delete to authenticated using (author_id = auth.uid());

-- Post Reactions
drop policy if exists "post_reactions_select_auth" on public.post_reactions;
create policy "post_reactions_select_auth" on public.post_reactions
  for select to authenticated using (true);

drop policy if exists "post_reactions_write_own" on public.post_reactions;
create policy "post_reactions_write_own" on public.post_reactions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Poll Votes
drop policy if exists "poll_votes_select_own" on public.poll_votes;
create policy "poll_votes_select_own" on public.poll_votes
  for select to authenticated using (user_id = auth.uid());

-- Bookmarks (strictly owner-only)
drop policy if exists "bookmarks_all_own" on public.bookmarks;
create policy "bookmarks_all_own" on public.bookmarks
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Post Comments
drop policy if exists "post_comments_select_auth" on public.post_comments;
create policy "post_comments_select_auth" on public.post_comments
  for select to authenticated using (true);

drop policy if exists "post_comments_insert_own" on public.post_comments;
create policy "post_comments_insert_own" on public.post_comments
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "post_comments_update_own" on public.post_comments;
create policy "post_comments_update_own" on public.post_comments
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "post_comments_delete_own" on public.post_comments;
create policy "post_comments_delete_own" on public.post_comments
  for delete to authenticated using (author_id = auth.uid());

-- Conversations (participants only)
drop policy if exists "conversations_select_participant" on public.conversations;
create policy "conversations_select_participant" on public.conversations
  for select to authenticated using (auth.uid() = any(participant_ids));

drop policy if exists "conversations_insert_participant" on public.conversations;
create policy "conversations_insert_participant" on public.conversations
  for insert to authenticated with check (auth.uid() = any(participant_ids));

drop policy if exists "conversations_update_participant" on public.conversations;
create policy "conversations_update_participant" on public.conversations
  for update to authenticated
  using (auth.uid() = any(participant_ids))
  with check (auth.uid() = any(participant_ids));

-- Direct Messages (participants only)
drop policy if exists "direct_messages_select_participant" on public.direct_messages;
create policy "direct_messages_select_participant" on public.direct_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and auth.uid() = any(c.participant_ids)
    )
  );

drop policy if exists "direct_messages_insert_sender" on public.direct_messages;
create policy "direct_messages_insert_sender" on public.direct_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid() and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and auth.uid() = any(c.participant_ids)
    )
  );

-- Notifications
drop policy if exists "notifications_select_recipient" on public.notifications;
create policy "notifications_select_recipient" on public.notifications
  for select to authenticated using (recipient_id = auth.uid());

drop policy if exists "notifications_insert_actor" on public.notifications;
create policy "notifications_insert_actor" on public.notifications
  for insert to authenticated with check (actor_id = auth.uid());

drop policy if exists "notifications_update_recipient" on public.notifications;
create policy "notifications_update_recipient" on public.notifications
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- Study Spaces & Children
drop policy if exists "study_spaces_select_auth" on public.study_spaces;
create policy "study_spaces_select_auth" on public.study_spaces
  for select to authenticated using (true);

drop policy if exists "study_spaces_insert_own" on public.study_spaces;
create policy "study_spaces_insert_own" on public.study_spaces
  for insert to authenticated with check (creator_id = auth.uid());

drop policy if exists "study_spaces_delete_own" on public.study_spaces;
create policy "study_spaces_delete_own" on public.study_spaces
  for delete to authenticated using (creator_id = auth.uid());

drop policy if exists "study_resources_select_auth" on public.study_resources;
create policy "study_resources_select_auth" on public.study_resources
  for select to authenticated using (true);

drop policy if exists "study_resources_insert_own" on public.study_resources;
create policy "study_resources_insert_own" on public.study_resources
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "study_questions_select_auth" on public.study_questions;
create policy "study_questions_select_auth" on public.study_questions
  for select to authenticated using (true);

drop policy if exists "study_questions_insert_own" on public.study_questions;
create policy "study_questions_insert_own" on public.study_questions
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "study_answers_select_auth" on public.study_answers;
create policy "study_answers_select_auth" on public.study_answers
  for select to authenticated using (true);

drop policy if exists "study_answers_insert_own" on public.study_answers;
create policy "study_answers_insert_own" on public.study_answers
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "study_room_messages_select_auth" on public.study_room_messages;
create policy "study_room_messages_select_auth" on public.study_room_messages
  for select to authenticated using (true);

drop policy if exists "study_room_messages_insert_own" on public.study_room_messages;
create policy "study_room_messages_insert_own" on public.study_room_messages
  for insert to authenticated with check (author_id = auth.uid());

-- Opportunities & Saved Tracker
drop policy if exists "opportunities_select_auth" on public.opportunities;
create policy "opportunities_select_auth" on public.opportunities
  for select to authenticated using (true);

drop policy if exists "opportunities_insert_own" on public.opportunities;
create policy "opportunities_insert_own" on public.opportunities
  for insert to authenticated with check (creator_id = auth.uid());

drop policy if exists "opportunities_delete_own" on public.opportunities;
create policy "opportunities_delete_own" on public.opportunities
  for delete to authenticated using (creator_id = auth.uid());

drop policy if exists "saved_opportunities_all_own" on public.saved_opportunities;
create policy "saved_opportunities_all_own" on public.saved_opportunities
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Campus Events & RSVPs
drop policy if exists "campus_events_select_auth" on public.campus_events;
create policy "campus_events_select_auth" on public.campus_events
  for select to authenticated using (true);

drop policy if exists "campus_events_insert_own" on public.campus_events;
create policy "campus_events_insert_own" on public.campus_events
  for insert to authenticated with check (organizer_id = auth.uid());

drop policy if exists "campus_events_delete_own" on public.campus_events;
create policy "campus_events_delete_own" on public.campus_events
  for delete to authenticated using (organizer_id = auth.uid());

drop policy if exists "event_rsvps_select_auth" on public.event_rsvps;
create policy "event_rsvps_select_auth" on public.event_rsvps
  for select to authenticated using (true);

drop policy if exists "event_rsvps_write_own" on public.event_rsvps;
create policy "event_rsvps_write_own" on public.event_rsvps
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Reports
drop policy if exists "reports_select_own" on public.reports;
create policy "reports_select_own" on public.reports
  for select to authenticated using (reporter_id = auth.uid());

drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 5. Supabase Storage Bucket & Policies (campusly-media)
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('campusly-media', 'campusly-media', true)
on conflict (id) do nothing;

drop policy if exists "campusly_media_public_read" on storage.objects;
create policy "campusly_media_public_read" on storage.objects
  for select using (bucket_id = 'campusly-media');

drop policy if exists "campusly_media_auth_upload" on storage.objects;
create policy "campusly_media_auth_upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'campusly-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "campusly_media_owner_update" on storage.objects;
create policy "campusly_media_owner_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'campusly-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'campusly-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "campusly_media_owner_delete" on storage.objects;
create policy "campusly_media_owner_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'campusly-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 6. Role Privileges (Required alongside RLS for PostgREST access)
-- ----------------------------------------------------------------------------

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

grant execute on function public.cast_poll_vote(text, text) to authenticated;
grant execute on function public.like_comment(text) to authenticated;
grant execute on function public.accept_study_answer(text, text) to authenticated;
grant execute on function public.mark_conversation_read(text) to authenticated;
grant execute on function public.delete_own_account() to authenticated;

alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;

alter default privileges in schema public
  grant usage, select on sequences to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Enable Realtime Publication & Reload PostgREST Schema Cache
-- ----------------------------------------------------------------------------

do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'profiles',
    'user_private_settings',
    'follows',
    'bookmarks',
    'posts',
    'post_comments',
    'conversations',
    'direct_messages',
    'notifications',
    'communities',
    'community_members',
    'study_spaces',
    'study_resources',
    'study_questions',
    'study_answers',
    'study_room_messages',
    'opportunities',
    'saved_opportunities',
    'campus_events'
  ];
begin
  foreach tbl in array realtime_tables loop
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
