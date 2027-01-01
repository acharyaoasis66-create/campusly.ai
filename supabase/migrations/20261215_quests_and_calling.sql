-- ============================================================================
-- Campusly — Quests 2.0 + Free WebRTC Audio Calling Migration
--
-- Backward-compatible, non-destructive migration safe to run on an existing
-- Campusly Supabase database without touching existing user data.
--
-- Includes:
--   PART 1 — CAMPUSLY QUESTS 2.0
--     1. Protected admin flag on public.profiles (cannot be self-escalated)
--     2. quests, quest_stage_answers (server-only puzzle verification),
--        quest_teams, quest_team_members, quest_participants,
--        quest_submissions (UNIQUE per user+quest), quest_xp_ledger
--        (immutable, UNIQUE(user_id, quest_id) anti-duplication),
--        user_quest_stats (with public leaderboard opt-out)
--     3. Atomic SECURITY DEFINER RPCs:
--        - verify_quest_stage_answer
--        - submit_quest_work
--        - review_quest_submission (admin-only approve/reject + atomic XP)
--        - set_quest_leaderboard_opt_in
--        - create_quest_team / join_quest_team
--     4. 12 curated starter quests across all 7 categories (zero fake stats)
--
--   PART 2 — FREE AUDIO CALLING (WebRTC + Free STUN + Supabase Realtime)
--     5. call_sessions (caller <> callee check, expiration, busy detection)
--     6. call_signals (authenticated SDP offer/answer + ICE candidates)
--     7. Atomic RPCs: start_audio_call, respond_to_audio_call
--
--   PART 3 — RLS POLICIES, GRANTS, REALTIME PUBLICATION & SCHEMA RELOAD
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Protected Admin Role on Profiles
-- ----------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_admin boolean not null default false;

-- Prevent clients from self-escalating profiles.is_admin via normal profile updates
create or replace function public.protect_profile_admin_flag()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_admin is distinct from old.is_admin then
    if current_user not in ('postgres', 'service_role', 'supabase_admin') then
      raise exception 'Only database administrators can change admin privileges.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_admin_flag on public.profiles;
create trigger trg_protect_profile_admin_flag
  before update on public.profiles
  for each row execute function public.protect_profile_admin_flag();

create or replace function public.is_quest_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_admin = true
  );
$$;

-- Grant initial admin access to the project owner account if already registered
update public.profiles p
set is_admin = true
from auth.users u
where p.id = u.id
  and lower(u.email) = 'gamingboss848@gmail.com'
  and p.is_admin = false;

-- ----------------------------------------------------------------------------
-- 2. Quests Core Tables
-- ----------------------------------------------------------------------------

create table if not exists public.quests (
  id text primary key,
  slug text unique not null,
  title text not null check (char_length(title) between 3 and 140),
  tagline text not null default '' check (char_length(tagline) <= 180),
  description text not null check (char_length(description) between 10 and 2400),
  category text not null check (
    category in (
      'brain_rush',
      'build_something',
      'campus_missions',
      'creative_chaos',
      'career_xp',
      'social_quests',
      'mystery_quests'
    )
  ),
  quest_type text not null default 'solo' check (
    quest_type in ('solo', 'team', 'timed', 'multi_stage', 'weekly', 'event')
  ),
  difficulty text not null default 'medium' check (
    difficulty in ('starter', 'medium', 'hard', 'legendary')
  ),
  estimated_minutes integer not null default 20 check (estimated_minutes between 2 and 600),
  time_limit_minutes integer check (time_limit_minutes is null or time_limit_minutes between 2 and 180),
  xp_reward integer not null default 100 check (xp_reward between 10 and 2000),
  instructions jsonb not null default '[]'::jsonb,
  stages jsonb not null default '[]'::jsonb,
  submission_mode text not null default 'review' check (
    submission_mode in ('auto_puzzle', 'review')
  ),
  submission_types text[] not null default '{text}',
  min_team_size integer not null default 1 check (min_team_size between 1 and 8),
  max_team_size integer not null default 1 check (max_team_size between 1 and 8),
  deadline timestamptz,
  is_featured boolean not null default false,
  is_published boolean not null default true,
  badge_code text not null default '',
  badge_label text not null default '',
  creator_id uuid references public.profiles(id) on delete set null,
  participants_count integer not null default 0,
  completions_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_quests_published_featured on public.quests (is_published, is_featured desc, created_at desc);
create index if not exists idx_quests_category on public.quests (category, is_published);
create index if not exists idx_quests_deadline on public.quests (deadline asc nulls last);

-- Server-only accepted answers for Mystery & Brain Rush puzzles (never directly readable by students)
create table if not exists public.quest_stage_answers (
  quest_id text not null references public.quests(id) on delete cascade,
  stage_id text not null,
  accepted_answers text[] not null,
  primary key (quest_id, stage_id)
);

-- Quest Teams (for Team & Collaborative Mystery Quests)
create table if not exists public.quest_teams (
  id text primary key,
  quest_id text not null references public.quests(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  leader_id uuid not null references public.profiles(id) on delete cascade,
  invite_code text unique not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_quest_teams_quest on public.quest_teams (quest_id);

create table if not exists public.quest_team_members (
  team_id text not null references public.quest_teams(id) on delete cascade,
  quest_id text not null references public.quests(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  display_name text not null,
  username text not null,
  avatar_url text not null default '',
  role text not null default 'member' check (role in ('leader', 'member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id),
  unique (quest_id, user_id)
);

-- Quest Participation & Progress (one row per student per quest)
create table if not exists public.quest_participants (
  quest_id text not null references public.quests(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'joined' check (
    status in ('saved', 'joined', 'in_progress', 'submitted', 'completed', 'rejected')
  ),
  team_id text references public.quest_teams(id) on delete set null,
  completed_stage_ids text[] not null default '{}',
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (quest_id, user_id)
);

create index if not exists idx_quest_participants_user on public.quest_participants (user_id, status);

-- Quest Submissions (strictly one active submission per student per quest to block farming/spam)
create table if not exists public.quest_submissions (
  id text primary key,
  quest_id text not null references public.quests(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  team_id text references public.quest_teams(id) on delete set null,
  author_display_name text not null,
  author_username text not null,
  author_avatar_url text not null default '',
  summary text not null check (char_length(trim(summary)) between 20 and 3000),
  artifact_url text not null default '' check (char_length(artifact_url) <= 1024),
  media_url text not null default '' check (char_length(media_url) <= 1024),
  file_url text not null default '' check (char_length(file_url) <= 1024),
  file_name text not null default '' check (char_length(file_name) <= 140),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_id uuid references public.profiles(id) on delete set null,
  review_feedback text not null default '' check (char_length(review_feedback) <= 1000),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (quest_id, user_id)
);

create index if not exists idx_quest_submissions_status on public.quest_submissions (status, created_at desc);

-- Immutable XP Ledger (hard UNIQUE(user_id, quest_id) guarantees zero duplicate XP awards)
create table if not exists public.quest_xp_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  quest_id text not null references public.quests(id) on delete cascade,
  xp_amount integer not null check (xp_amount > 0),
  reason text not null default 'quest_completed',
  badge_code text not null default '',
  badge_label text not null default '',
  awarded_at timestamptz not null default now(),
  unique (user_id, quest_id)
);

create index if not exists idx_quest_xp_ledger_user_date on public.quest_xp_ledger (user_id, awarded_at desc);
create index if not exists idx_quest_xp_ledger_weekly on public.quest_xp_ledger (awarded_at desc);

-- Materialized Student Quest Progression & Fair Leaderboard Opt-Out
create table if not exists public.user_quest_stats (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  total_xp integer not null default 0,
  completed_count integer not null default 0,
  level integer not null default 1,
  badges jsonb not null default '[]'::jsonb,
  show_on_leaderboard boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_quest_stats_leaderboard
  on public.user_quest_stats (show_on_leaderboard, total_xp desc);

-- ----------------------------------------------------------------------------
-- 3. Triggers for Real Counts & Atomic XP Progression
-- ----------------------------------------------------------------------------

create or replace function public.sync_quest_participant_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quest_id text;
begin
  v_quest_id := coalesce(new.quest_id, old.quest_id);
  update public.quests
  set participants_count = (
    select count(*)::int from public.quest_participants
    where quest_id = v_quest_id and status <> 'saved'
  )
  where id = v_quest_id;
  return null;
end;
$$;

drop trigger if exists trg_sync_quest_participants on public.quest_participants;
create trigger trg_sync_quest_participants
  after insert or update of status or delete on public.quest_participants
  for each row execute function public.sync_quest_participant_count();

create or replace function public.sync_quest_xp_stats()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_quest_id text;
  v_total_xp integer;
  v_completed integer;
  v_level integer;
  v_badges jsonb;
begin
  v_uid := coalesce(new.user_id, old.user_id);
  v_quest_id := coalesce(new.quest_id, old.quest_id);

  select
    coalesce(sum(xp_amount), 0)::int,
    count(*)::int,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'code', badge_code,
          'label', badge_label,
          'questId', quest_id,
          'awardedAt', awarded_at
        )
      ) filter (where badge_code <> ''),
      '[]'::jsonb
    )
  into v_total_xp, v_completed, v_badges
  from public.quest_xp_ledger
  where user_id = v_uid;

  -- Balanced progressive leveling: L1=0, L2=200, L3=500, L4=900, L5=1400...
  v_level := greatest(1, floor((sqrt(1 + (8.0 * v_total_xp / 200.0)) - 1) / 2)::int + 1);

  insert into public.user_quest_stats (user_id, total_xp, completed_count, level, badges, updated_at)
  values (v_uid, v_total_xp, v_completed, v_level, v_badges, now())
  on conflict (user_id) do update
    set total_xp = excluded.total_xp,
        completed_count = excluded.completed_count,
        level = excluded.level,
        badges = excluded.badges,
        updated_at = now();

  update public.quests
  set completions_count = (
    select count(*)::int from public.quest_xp_ledger where quest_id = v_quest_id
  )
  where id = v_quest_id;

  return null;
end;
$$;

drop trigger if exists trg_sync_quest_xp_stats on public.quest_xp_ledger;
create trigger trg_sync_quest_xp_stats
  after insert or delete on public.quest_xp_ledger
  for each row execute function public.sync_quest_xp_stats();

-- ----------------------------------------------------------------------------
-- 4. Atomic Server-Side Quest RPCs (Anti-Farming, Anti-Duplicate XP)
-- ----------------------------------------------------------------------------

-- Internal helper to award XP safely once per (user_id, quest_id)
create or replace function public.award_quest_xp_once(p_user_id uuid, p_quest_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quest public.quests%rowtype;
  v_inserted integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext(p_user_id::text || ':qxp:' || p_quest_id));

  select * into v_quest from public.quests where id = p_quest_id;
  if v_quest.id is null then
    raise exception 'Quest not found.';
  end if;

  insert into public.quest_xp_ledger (user_id, quest_id, xp_amount, reason, badge_code, badge_label)
  values (
    p_user_id,
    p_quest_id,
    v_quest.xp_reward,
    'quest_completed',
    coalesce(v_quest.badge_code, ''),
    coalesce(v_quest.badge_label, '')
  )
  on conflict (user_id, quest_id) do nothing;

  get diagnostics v_inserted = row_count;

  insert into public.quest_participants (quest_id, user_id, status, started_at, completed_at, updated_at)
  values (p_quest_id, p_user_id, 'completed', now(), now(), now())
  on conflict (quest_id, user_id) do update
    set status = 'completed',
        completed_at = coalesce(public.quest_participants.completed_at, now()),
        updated_at = now();

  return v_inserted > 0;
end;
$$;

-- Verify a Brain Rush or Mystery Quest puzzle stage on the server
create or replace function public.verify_quest_stage_answer(
  p_quest_id text,
  p_stage_id text,
  p_answer text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_quest public.quests%rowtype;
  v_accepted text[];
  v_normalized text;
  v_match boolean := false;
  v_existing_stages text[] := '{}';
  v_next_stages text[];
  v_total_stages integer;
  v_completed boolean := false;
  v_awarded boolean := false;
  v_team_id text;
  v_member record;
begin
  if v_uid is null then
    raise exception 'Not authenticated.';
  end if;

  select * into v_quest from public.quests where id = p_quest_id and is_published = true;
  if v_quest.id is null then
    raise exception 'Quest not found.';
  end if;

  if v_quest.deadline is not null and v_quest.deadline < now() then
    raise exception 'This quest deadline has passed.';
  end if;

  select accepted_answers into v_accepted
  from public.quest_stage_answers
  where quest_id = p_quest_id and stage_id = p_stage_id;

  if v_accepted is null or array_length(v_accepted, 1) is null then
    raise exception 'Stage verification is not configured for this stage.';
  end if;

  v_normalized := lower(regexp_replace(trim(coalesce(p_answer, '')), '\s+', ' ', 'g'));
  if char_length(v_normalized) = 0 then
    return jsonb_build_object('correct', false, 'message', 'Enter an answer to test your clue.');
  end if;

  select exists (
    select 1 from unnest(v_accepted) a
    where lower(regexp_replace(trim(a), '\s+', ' ', 'g')) = v_normalized
  ) into v_match;

  if not v_match then
    return jsonb_build_object('correct', false, 'message', 'Not quite — double-check the clue and try again.');
  end if;

  -- Ensure participant record exists
  insert into public.quest_participants (quest_id, user_id, status, started_at, updated_at)
  values (p_quest_id, v_uid, 'in_progress', now(), now())
  on conflict (quest_id, user_id) do update
    set status = case
          when public.quest_participants.status in ('saved', 'joined') then 'in_progress'
          else public.quest_participants.status
        end,
        started_at = coalesce(public.quest_participants.started_at, now()),
        updated_at = now();

  select completed_stage_ids, team_id
  into v_existing_stages, v_team_id
  from public.quest_participants
  where quest_id = p_quest_id and user_id = v_uid
  for update;

  if not (p_stage_id = any(coalesce(v_existing_stages, '{}'))) then
    v_next_stages := array_append(coalesce(v_existing_stages, '{}'), p_stage_id);
  else
    v_next_stages := coalesce(v_existing_stages, '{}');
  end if;

  update public.quest_participants
  set completed_stage_ids = v_next_stages,
      updated_at = now()
  where quest_id = p_quest_id and user_id = v_uid;

  -- Sync unlocked stage to teammates on the same quest team
  if v_team_id is not null then
    update public.quest_participants
    set completed_stage_ids = (
      select array_agg(distinct s) from unnest(coalesce(completed_stage_ids, '{}') || v_next_stages) s
    ),
        updated_at = now()
    where quest_id = p_quest_id and team_id = v_team_id;
  end if;

  v_total_stages := coalesce(jsonb_array_length(v_quest.stages), 0);
  if v_total_stages > 0 and array_length(v_next_stages, 1) >= v_total_stages and v_quest.submission_mode = 'auto_puzzle' then
    v_completed := true;
    v_awarded := public.award_quest_xp_once(v_uid, p_quest_id);

    -- Also award XP to teammates if solved as a team
    if v_team_id is not null then
      for v_member in
        select user_id from public.quest_team_members
        where team_id = v_team_id and user_id <> v_uid
      loop
        perform public.award_quest_xp_once(v_member.user_id, p_quest_id);
      end loop;
    end if;

    if v_awarded then
      insert into public.notifications (
        id, recipient_id, actor_id, actor_name, actor_username, actor_avatar_url,
        type, title, body, target_type, target_id, is_read
      )
      select
        'notif_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 6),
        v_uid, v_uid, p.display_name, p.username, p.avatar_url,
        'quest',
        'Quest completed: ' || v_quest.title,
        'You solved every stage and earned +' || v_quest.xp_reward || ' XP.',
        'quest',
        v_quest.id,
        false
      from public.profiles p where p.id = v_uid;
    end if;
  end if;

  return jsonb_build_object(
    'correct', true,
    'completedStageIds', v_next_stages,
    'questCompleted', v_completed,
    'xpAwarded', case when v_awarded then v_quest.xp_reward else 0 end
  );
end;
$$;

-- Submit real work for reviewed quests (anti-spam length + URL validation + prevents resubmitting after completion)
create or replace function public.submit_quest_work(
  p_quest_id text,
  p_summary text,
  p_artifact_url text default '',
  p_media_url text default '',
  p_file_url text default '',
  p_file_name text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_quest public.quests%rowtype;
  v_profile public.profiles%rowtype;
  v_team_id text;
  v_clean_summary text;
  v_clean_artifact text;
  v_clean_media text;
  v_clean_file text;
  v_sub_id text;
begin
  if v_uid is null then
    raise exception 'Not authenticated.';
  end if;

  select * into v_quest from public.quests where id = p_quest_id and is_published = true;
  if v_quest.id is null then
    raise exception 'Quest not found.';
  end if;

  if v_quest.deadline is not null and v_quest.deadline < now() then
    raise exception 'This quest deadline has passed.';
  end if;

  if exists (
    select 1 from public.quest_xp_ledger where user_id = v_uid and quest_id = p_quest_id
  ) then
    raise exception 'You have already completed this quest and earned its XP.';
  end if;

  v_clean_summary := trim(coalesce(p_summary, ''));
  if char_length(v_clean_summary) < 25 then
    raise exception 'Please share at least 25 characters explaining what you built, discovered, or solved.';
  end if;

  v_clean_artifact := trim(coalesce(p_artifact_url, ''));
  v_clean_media := trim(coalesce(p_media_url, ''));
  v_clean_file := trim(coalesce(p_file_url, ''));

  if v_clean_artifact <> '' and v_clean_artifact !~* '^https?://' then
    raise exception 'Project or proof links must start with https:// or http://.';
  end if;
  if v_clean_media <> '' and v_clean_media !~* '^https?://' then
    raise exception 'Media URL must start with https:// or http://.';
  end if;
  if v_clean_file <> '' and v_clean_file !~* '^https?://' then
    raise exception 'Attachment URL must start with https:// or http://.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  select team_id into v_team_id from public.quest_participants where quest_id = p_quest_id and user_id = v_uid;

  v_sub_id := 'qsub_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 6);

  insert into public.quest_submissions (
    id, quest_id, user_id, team_id,
    author_display_name, author_username, author_avatar_url,
    summary, artifact_url, media_url, file_url, file_name,
    status, review_feedback, updated_at
  )
  values (
    v_sub_id, p_quest_id, v_uid, v_team_id,
    v_profile.display_name, v_profile.username, v_profile.avatar_url,
    left(v_clean_summary, 3000),
    left(v_clean_artifact, 1024),
    left(v_clean_media, 1024),
    left(v_clean_file, 1024),
    left(trim(coalesce(p_file_name, '')), 140),
    'pending',
    '',
    now()
  )
  on conflict (quest_id, user_id) do update
    set summary = excluded.summary,
        artifact_url = excluded.artifact_url,
        media_url = excluded.media_url,
        file_url = excluded.file_url,
        file_name = excluded.file_name,
        team_id = coalesce(excluded.team_id, public.quest_submissions.team_id),
        status = 'pending',
        review_feedback = '',
        reviewed_at = null,
        updated_at = now()
  returning id into v_sub_id;

  insert into public.quest_participants (quest_id, user_id, status, started_at, updated_at)
  values (p_quest_id, v_uid, 'submitted', now(), now())
  on conflict (quest_id, user_id) do update
    set status = 'submitted',
        started_at = coalesce(public.quest_participants.started_at, now()),
        updated_at = now();

  return jsonb_build_object('submissionId', v_sub_id, 'status', 'pending');
end;
$$;

-- Admin-only submission review RPC (approving atomically awards XP once and notifies student)
create or replace function public.review_quest_submission(
  p_submission_id text,
  p_decision text,
  p_feedback text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid := auth.uid();
  v_sub public.quest_submissions%rowtype;
  v_quest public.quests%rowtype;
  v_admin_profile public.profiles%rowtype;
  v_awarded boolean := false;
  v_member record;
begin
  if v_admin_id is null or not public.is_quest_admin() then
    raise exception 'Admin authorization required to review quest submissions.';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.';
  end if;

  select * into v_sub from public.quest_submissions where id = p_submission_id for update;
  if v_sub.id is null then
    raise exception 'Submission not found.';
  end if;

  select * into v_quest from public.quests where id = v_sub.quest_id;
  select * into v_admin_profile from public.profiles where id = v_admin_id;

  update public.quest_submissions
  set status = p_decision,
      reviewer_id = v_admin_id,
      review_feedback = left(trim(coalesce(p_feedback, '')), 1000),
      reviewed_at = now(),
      updated_at = now()
  where id = p_submission_id;

  if p_decision = 'approved' then
    v_awarded := public.award_quest_xp_once(v_sub.user_id, v_sub.quest_id);

    if v_sub.team_id is not null then
      for v_member in
        select user_id from public.quest_team_members
        where team_id = v_sub.team_id and user_id <> v_sub.user_id
      loop
        perform public.award_quest_xp_once(v_member.user_id, v_sub.quest_id);
      end loop;
    end if;

    insert into public.notifications (
      id, recipient_id, actor_id, actor_name, actor_username, actor_avatar_url,
      type, title, body, target_type, target_id, is_read
    )
    values (
      'notif_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 6),
      v_sub.user_id,
      v_admin_id,
      v_admin_profile.display_name,
      v_admin_profile.username,
      v_admin_profile.avatar_url,
      'quest',
      'Quest approved: ' || v_quest.title,
      case
        when trim(coalesce(p_feedback, '')) <> '' then '+' || v_quest.xp_reward || ' XP · ' || left(trim(p_feedback), 160)
        else 'Your submission was approved! You earned +' || v_quest.xp_reward || ' XP.'
      end,
      'quest',
      v_quest.id,
      false
    );
  else
    update public.quest_participants
    set status = 'rejected',
        updated_at = now()
    where quest_id = v_sub.quest_id and user_id = v_sub.user_id;

    insert into public.notifications (
      id, recipient_id, actor_id, actor_name, actor_username, actor_avatar_url,
      type, title, body, target_type, target_id, is_read
    )
    values (
      'notif_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 6),
      v_sub.user_id,
      v_admin_id,
      v_admin_profile.display_name,
      v_admin_profile.username,
      v_admin_profile.avatar_url,
      'quest',
      'Quest revision requested: ' || v_quest.title,
      coalesce(nullif(trim(p_feedback), ''), 'Please review the quest requirements and resubmit.'),
      'quest',
      v_quest.id,
      false
    );
  end if;

  return jsonb_build_object('status', p_decision, 'xpAwarded', v_awarded);
end;
$$;

-- Leaderboard opt-in / opt-out without letting users tamper with XP totals
create or replace function public.set_quest_leaderboard_opt_in(p_opt_in boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated.';
  end if;

  insert into public.user_quest_stats (user_id, show_on_leaderboard, updated_at)
  values (v_uid, p_opt_in, now())
  on conflict (user_id) do update
    set show_on_leaderboard = p_opt_in,
        updated_at = now();
end;
$$;

-- Create a Quest Team
create or replace function public.create_quest_team(p_quest_id text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_quest public.quests%rowtype;
  v_profile public.profiles%rowtype;
  v_team_id text;
  v_code text;
begin
  if v_uid is null then
    raise exception 'Not authenticated.';
  end if;

  select * into v_quest from public.quests where id = p_quest_id and is_published = true;
  if v_quest.id is null then
    raise exception 'Quest not found.';
  end if;

  if v_quest.max_team_size <= 1 then
    raise exception 'This is a solo quest.';
  end if;

  if exists (select 1 from public.quest_team_members where quest_id = p_quest_id and user_id = v_uid) then
    raise exception 'You are already in a team for this quest.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  v_team_id := 'qteam_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 6);
  v_code := upper(substr(md5(v_team_id || random()::text), 1, 6));

  insert into public.quest_teams (id, quest_id, name, leader_id, invite_code)
  values (v_team_id, p_quest_id, left(trim(p_name), 60), v_uid, v_code);

  insert into public.quest_team_members (team_id, quest_id, user_id, display_name, username, avatar_url, role)
  values (v_team_id, p_quest_id, v_uid, v_profile.display_name, v_profile.username, v_profile.avatar_url, 'leader');

  insert into public.quest_participants (quest_id, user_id, status, team_id, started_at, updated_at)
  values (p_quest_id, v_uid, 'joined', v_team_id, now(), now())
  on conflict (quest_id, user_id) do update
    set team_id = v_team_id,
        status = case when public.quest_participants.status = 'saved' then 'joined' else public.quest_participants.status end,
        updated_at = now();

  return jsonb_build_object('teamId', v_team_id, 'inviteCode', v_code);
end;
$$;

-- Join a Quest Team via invite code
create or replace function public.join_quest_team(p_invite_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_team public.quest_teams%rowtype;
  v_quest public.quests%rowtype;
  v_profile public.profiles%rowtype;
  v_member_count integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated.';
  end if;

  select * into v_team from public.quest_teams where upper(invite_code) = upper(trim(p_invite_code));
  if v_team.id is null then
    raise exception 'Team invite code not found.';
  end if;

  select * into v_quest from public.quests where id = v_team.quest_id;
  select count(*)::int into v_member_count from public.quest_team_members where team_id = v_team.id;
  if v_member_count >= v_quest.max_team_size then
    raise exception 'This team is already full.';
  end if;

  if exists (select 1 from public.quest_team_members where quest_id = v_team.quest_id and user_id = v_uid) then
    raise exception 'You are already in a team for this quest.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;

  insert into public.quest_team_members (team_id, quest_id, user_id, display_name, username, avatar_url, role)
  values (v_team.id, v_team.quest_id, v_uid, v_profile.display_name, v_profile.username, v_profile.avatar_url, 'member');

  insert into public.quest_participants (quest_id, user_id, status, team_id, started_at, updated_at)
  values (v_team.quest_id, v_uid, 'joined', v_team.id, now(), now())
  on conflict (quest_id, user_id) do update
    set team_id = v_team.id,
        status = case when public.quest_participants.status = 'saved' then 'joined' else public.quest_participants.status end,
        updated_at = now();

  return jsonb_build_object('teamId', v_team.id, 'questId', v_team.quest_id, 'teamName', v_team.name);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Free Audio Calling Tables & Secure Signaling RPCs (WebRTC + Free STUN)
-- ----------------------------------------------------------------------------

create table if not exists public.call_sessions (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  caller_id uuid not null references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  caller_name text not null,
  caller_avatar_url text not null default '',
  callee_name text not null,
  callee_avatar_url text not null default '',
  status text not null default 'ringing' check (
    status in ('ringing', 'connecting', 'connected', 'declined', 'missed', 'busy', 'ended', 'failed')
  ),
  ended_reason text not null default '',
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  expires_at timestamptz not null default (now() + interval '45 seconds'),
  check (caller_id <> callee_id)
);

create index if not exists idx_call_sessions_callee_status on public.call_sessions (callee_id, status, created_at desc);
create index if not exists idx_call_sessions_caller_status on public.call_sessions (caller_id, status, created_at desc);

create table if not exists public.call_signals (
  id uuid primary key default gen_random_uuid(),
  call_id text not null references public.call_sessions(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  signal_type text not null check (signal_type in ('offer', 'answer', 'ice', 'hangup')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create index if not exists idx_call_signals_call_created on public.call_signals (call_id, created_at asc);

-- Authenticated server-verified call initiation (blocks self-calls, impersonation, and busy collisions)
create or replace function public.start_audio_call(
  p_conversation_id text,
  p_callee_id uuid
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

  -- End any stale calls left open by this caller
  update public.call_sessions
  set status = 'ended',
      ended_at = now(),
      ended_reason = 'superseded'
  where caller_id = v_caller_id and status in ('ringing', 'connecting');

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
      status, ended_reason, ended_at
    )
    values (
      v_call_id, p_conversation_id, v_caller_id, p_callee_id,
      v_caller.display_name, v_caller.avatar_url, v_callee.display_name, v_callee.avatar_url,
      'busy', 'recipient_busy', now()
    );
    return jsonb_build_object('callId', v_call_id, 'status', 'busy');
  end if;

  insert into public.call_sessions (
    id, conversation_id, caller_id, callee_id,
    caller_name, caller_avatar_url, callee_name, callee_avatar_url,
    status, expires_at
  )
  values (
    v_call_id, p_conversation_id, v_caller_id, p_callee_id,
    v_caller.display_name, v_caller.avatar_url, v_callee.display_name, v_callee.avatar_url,
    'ringing', now() + interval '45 seconds'
  );

  return jsonb_build_object(
    'callId', v_call_id,
    'status', 'ringing',
    'callerName', v_caller.display_name,
    'calleeName', v_callee.display_name,
    'calleeAvatarUrl', v_callee.avatar_url
  );
end;
$$;

-- Authorized call state transitions (only callee can accept/decline; only participants can end)
create or replace function public.respond_to_audio_call(
  p_call_id text,
  p_action text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_call public.call_sessions%rowtype;
  v_next_status text;
begin
  if v_uid is null then
    raise exception 'Not authenticated.';
  end if;

  select * into v_call from public.call_sessions where id = p_call_id for update;
  if v_call.id is null then
    raise exception 'Call session not found.';
  end if;

  if v_uid <> v_call.caller_id and v_uid <> v_call.callee_id then
    raise exception 'Not authorized for this call.';
  end if;

  if p_action in ('accept', 'decline') and v_uid <> v_call.callee_id then
    raise exception 'Only the call recipient can accept or decline.';
  end if;

  if p_action = 'accept' then
    if v_call.status <> 'ringing' or v_call.expires_at <= now() then
      raise exception 'This call invitation is no longer active.';
    end if;
    v_next_status := 'connecting';
  elsif p_action = 'connected' then
    v_next_status := 'connected';
  elsif p_action = 'decline' then
    v_next_status := 'declined';
  elsif p_action = 'miss' then
    v_next_status := 'missed';
  elsif p_action = 'fail' then
    v_next_status := 'failed';
  elsif p_action = 'end' then
    v_next_status := 'ended';
  else
    raise exception 'Invalid call action.';
  end if;

  update public.call_sessions
  set status = v_next_status,
      answered_at = case when v_next_status in ('connecting', 'connected') then coalesce(answered_at, now()) else answered_at end,
      ended_at = case when v_next_status in ('declined', 'missed', 'busy', 'ended', 'failed') then coalesce(ended_at, now()) else ended_at end,
      ended_reason = case when trim(coalesce(p_reason, '')) <> '' then left(trim(p_reason), 120) else ended_reason end
  where id = p_call_id;

  return jsonb_build_object('callId', p_call_id, 'status', v_next_status);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Row-Level Security Policies
-- ----------------------------------------------------------------------------

alter table public.quests enable row level security;
alter table public.quest_stage_answers enable row level security;
alter table public.quest_teams enable row level security;
alter table public.quest_team_members enable row level security;
alter table public.quest_participants enable row level security;
alter table public.quest_submissions enable row level security;
alter table public.quest_xp_ledger enable row level security;
alter table public.user_quest_stats enable row level security;
alter table public.call_sessions enable row level security;
alter table public.call_signals enable row level security;

-- Quests
drop policy if exists "quests_select_published_or_admin" on public.quests;
create policy "quests_select_published_or_admin" on public.quests
  for select to authenticated
  using (is_published = true or public.is_quest_admin());

drop policy if exists "quests_admin_write" on public.quests;
create policy "quests_admin_write" on public.quests
  for all to authenticated
  using (public.is_quest_admin())
  with check (public.is_quest_admin());

-- Stage answers: strictly admin-only (never readable by regular students)
drop policy if exists "quest_stage_answers_admin_only" on public.quest_stage_answers;
create policy "quest_stage_answers_admin_only" on public.quest_stage_answers
  for all to authenticated
  using (public.is_quest_admin())
  with check (public.is_quest_admin());

-- Teams & Team Members
drop policy if exists "quest_teams_select_auth" on public.quest_teams;
create policy "quest_teams_select_auth" on public.quest_teams
  for select to authenticated using (true);

drop policy if exists "quest_team_members_select_auth" on public.quest_team_members;
create policy "quest_team_members_select_auth" on public.quest_team_members
  for select to authenticated using (true);

drop policy if exists "quest_team_members_delete_self" on public.quest_team_members;
create policy "quest_team_members_delete_self" on public.quest_team_members
  for delete to authenticated using (user_id = auth.uid());

-- Quest Participants
drop policy if exists "quest_participants_select_visible" on public.quest_participants;
create policy "quest_participants_select_visible" on public.quest_participants
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_quest_admin()
    or exists (
      select 1 from public.profiles pr
      where pr.id = user_id and pr.is_private = false
    )
    or exists (
      select 1 from public.follows f
      where f.follower_id = auth.uid() and f.target_id = user_id and f.status = 'accepted'
    )
  );

drop policy if exists "quest_participants_insert_own" on public.quest_participants;
create policy "quest_participants_insert_own" on public.quest_participants
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status in ('saved', 'joined', 'in_progress')
  );

drop policy if exists "quest_participants_update_own" on public.quest_participants;
create policy "quest_participants_update_own" on public.quest_participants
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and status in ('saved', 'joined', 'in_progress')
  );

drop policy if exists "quest_participants_delete_own" on public.quest_participants;
create policy "quest_participants_delete_own" on public.quest_participants
  for delete to authenticated
  using (user_id = auth.uid() and status in ('saved', 'joined'));

-- Quest Submissions (students read own; admins read all; writes go through submit_quest_work / review_quest_submission)
drop policy if exists "quest_submissions_select_own_or_admin" on public.quest_submissions;
create policy "quest_submissions_select_own_or_admin" on public.quest_submissions
  for select to authenticated
  using (user_id = auth.uid() or public.is_quest_admin());

-- XP Ledger (read-only for authenticated users; writes strictly inside SECURITY DEFINER RPCs)
drop policy if exists "quest_xp_ledger_select_visible" on public.quest_xp_ledger;
create policy "quest_xp_ledger_select_visible" on public.quest_xp_ledger
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_quest_admin()
    or exists (
      select 1 from public.user_quest_stats s
      where s.user_id = quest_xp_ledger.user_id and s.show_on_leaderboard = true
    )
  );

-- User Quest Stats (read-only for leaderboard opted-in or own row; writes via triggers/RPC)
drop policy if exists "user_quest_stats_select_visible" on public.user_quest_stats;
create policy "user_quest_stats_select_visible" on public.user_quest_stats
  for select to authenticated
  using (user_id = auth.uid() or show_on_leaderboard = true or public.is_quest_admin());

-- Call Sessions (only caller or callee can see their own calls)
drop policy if exists "call_sessions_select_participant" on public.call_sessions;
create policy "call_sessions_select_participant" on public.call_sessions
  for select to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());

-- Call Signals (only participants of the call can read or send signals, and sender_id must equal auth.uid())
drop policy if exists "call_signals_select_participant" on public.call_signals;
create policy "call_signals_select_participant" on public.call_signals
  for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

drop policy if exists "call_signals_insert_participant" on public.call_signals;
create policy "call_signals_insert_participant" on public.call_signals
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.call_sessions cs
      where cs.id = call_id
        and (
          (cs.caller_id = auth.uid() and cs.callee_id = recipient_id)
          or (cs.callee_id = auth.uid() and cs.caller_id = recipient_id)
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Curated Starter Quests Seed (12 High-Craft Challenges, Zero Fake Stats)
-- ----------------------------------------------------------------------------

insert into public.quests (
  id, slug, title, tagline, description, category, quest_type, difficulty,
  estimated_minutes, time_limit_minutes, xp_reward, instructions, stages,
  submission_mode, submission_types, min_team_size, max_team_size,
  deadline, is_featured, is_published, badge_code, badge_label
)
values
  (
    'quest_midnight_cipher',
    'midnight-library-cipher',
    'The Midnight Library Cipher',
    'A 3-stage campus treasure hunt hidden inside archival call numbers and shifted ink.',
    'Someone left three annotated index cards tucked inside the third-floor quiet stacks. Each clue unlocks the next coordinate of a classic campus riddle. Solve it solo or form a 2-to-4 student squad to crack all three stages.',
    'mystery_quests', 'multi_stage', 'hard', 25, null, 250,
    '["Read each archival clue carefully — every detail is intentional.","Form a team if you want to split the decoding work; solving any stage unlocks it for your whole squad.","Enter the exact decoded keyword for each stage to unlock the next chamber."]'::jsonb,
    '[
      {
        "id": "stage_1",
        "title": "Card I: The Shifted Spine",
        "prompt": "Stamped along the book spine is the cipher text: \"F D P S X V\". Below it is a pencil note: \"Step back three shelves in the alphabet.\" What 6-letter word appears?",
        "hint": "Shift each letter backward by 3 positions (D -> A, F -> C)."
      },
      {
        "id": "stage_2",
        "title": "Card II: The Binary Bell Tower",
        "prompt": "The library clock chimes in short (0) and long (1) pulses: 01001110 01001111 01010100 01000101. Convert the 4 ASCII bytes to reveal the hidden word.",
        "hint": "Each 8-bit group is a capital ASCII letter (01000001 = A = 65)."
      },
      {
        "id": "stage_3",
        "title": "Card III: The Acrostic Vault",
        "prompt": "Read the first letter of every line in the librarian''s final note: \"Quiet hallways hold old clues / Under warm lamps students think / Every riddle rewards curiosity / Seeking answers through the night / Turning sparks into discovery.\" What 5-letter word opens the vault?",
        "hint": "Take the first letter of each of the 5 lines in order."
      }
    ]'::jsonb,
    'auto_puzzle', '{puzzle}', 1, 4, null, true, true, 'archivist', 'Midnight Archivist'
  ),
  (
    'quest_off_by_one',
    'off-by-one-sabotage',
    'The Off-By-One Sabotage',
    'Spot the subtle bug hiding inside a campus exam-scheduler loop before the clock hits zero.',
    'A student-built study scheduler keeps dropping the final review slot every Friday night. Read the snippet carefully, trace the boundary condition, and pinpoint the exact output or line causing the silent data loss.',
    'brain_rush', 'timed', 'medium', 10, 10, 140,
    '["Start the 10-minute timer when you are ready to focus.","Trace the loop carefully on paper or in your head without guessing.","Submit the exact output produced by the buggy snippet."]'::jsonb,
    '[
      {
        "id": "stage_1",
        "title": "Trace the Faulty Binary Search",
        "prompt": "Given sorted array arr = [4, 8, 15, 16, 23, 42] and target = 42, a bug sets `right = arr.length - 2` instead of `arr.length - 1` inside a classic binary search that returns the index or -1 if not found. What value does the buggy function return?",
        "hint": "Index 5 (value 42) is excluded from the initial search bounds [0..4]."
      },
      {
        "id": "stage_2",
        "title": "Fix the Complexity Trap",
        "prompt": "If a deduplication function checks `result.includes(x)` inside a loop over N items instead of using a Set, what is the Big-O time complexity? (Answer format: O(n^2) or O(n))",
        "hint": "Linear search inside a linear loop multiplies N by N."
      }
    ]'::jsonb,
    'auto_puzzle', '{puzzle}', 1, 1, null, false, true, 'bug_hunter', 'Bug Hunter'
  ),
  (
    'quest_packet_ghost',
    'protocol-ghost-packet-trace',
    'Protocol Ghost: Packet Trace',
    'Decode an intercepted campus CTF beacon from Base64 and port clues.',
    'Welcome to a bite-sized cybersecurity challenge. A test beacon on the robotics lab sandbox transmitted two encoded payloads. Decode both stages to claim your Cybersecurity Scout badge.',
    'brain_rush', 'multi_stage', 'hard', 15, null, 180,
    '["Decode each payload using standard encodings (Base64 and Hex).","No external hacking tools required — pure CS fundamentals.","Complete both stages to earn instant verified XP."]'::jsonb,
    '[
      {
        "id": "stage_1",
        "title": "Stage 1: Base64 Beacon",
        "prompt": "The beacon header contains Base64 string: `U0lHTkFM`. Decode it to plain English.",
        "hint": "6 bytes in Base64 decode to a 6-letter uppercase English word starting with S."
      },
      {
        "id": "stage_2",
        "title": "Stage 2: Hex Checksum",
        "prompt": "The payload ends with hex bytes `4B 45 59`. Decode these three ASCII hex pairs.",
        "hint": "0x4B = 75 (K), 0x45 = 69 (E), 0x59 = 89 (Y)."
      }
    ]'::jsonb,
    'auto_puzzle', '{puzzle}', 1, 1, null, false, true, 'packet_scout', 'Packet Scout'
  ),
  (
    'quest_60min_microtool',
    '60-minute-micro-tool-sprint',
    '60-Minute Micro-Tool Sprint',
    'Build one genuinely useful tiny web app or script that solves an everyday college annoyance.',
    'No massive frameworks required. Pick one real friction point — GPA calculator, dining hall countdown, lecture note formatter, or Pomodoro study tracker — and ship a working v1 in an hour. Share your link or screenshot and what trade-offs you made.',
    'build_something', 'weekly', 'medium', 60, null, 220,
    '["Pick one concrete problem students actually face this week.","Keep the scope tiny so you can finish a working prototype in ~60 minutes.","Submit a live link, GitHub repo, or screenshot plus a short note on how it works."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,link,image}', 1, 1, now() + interval '7 days', false, true, 'micro_builder', 'Rapid Builder'
  ),
  (
    'quest_imaginary_startup',
    'imaginary-campus-startup-page',
    'Landing Page for an Absurdly Useful Campus Startup',
    'Design and build a sharp one-page pitch for a fictional startup your campus actually wishes existed.',
    'Think "Uber for forgotten phone chargers in the library" or "Real-time empty microwave radar." Craft a clean landing page with a clear value prop, one standout visual, and zero corporate fluff.',
    'build_something', 'solo', 'starter', 45, null, 160,
    '["Invent a memorable campus startup concept with a real pain point.","Design or code a single-page showcase (Figma, HTML/CSS, React, or live URL).","Share your link or screenshot along with the pitch in 2-3 sentences."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,link,image}', 1, 1, null, false, true, 'launch_craft', 'Launch Crafter'
  ),
  (
    'quest_hidden_corner',
    'hidden-campus-corner-expedition',
    'Hidden Corner Expedition',
    'Find the most underrated study nook, terrace, or quiet studio on your campus and review it like an architect.',
    'Step outside your usual route between classes. Discover a public spot on campus you have never worked from before. Note the lighting, noise level, outlets, and best time of day — without sharing anyone''s private location or photographing people without consent.',
    'campus_missions', 'solo', 'starter', 30, null, 110,
    '["Explore a public building, courtyard, or library floor you rarely visit.","Rate the vibe, natural light, seating, and power outlet situation.","Share a brief field guide (and an optional scenery photo with no unconsented faces)."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,image}', 1, 1, null, false, true, 'campus_scout', 'Campus Scout'
  ),
  (
    'quest_cross_dept_interview',
    'cross-department-builder-chat',
    'Cross-Department Builder Chat',
    'Talk to a student outside your major about what they are building and share 3 surprising insights.',
    'Some of the best college ideas happen when engineers talk to film majors, or biologists talk to designers. Have a genuine 10-minute conversation with someone from another department (with their permission to share the takeaways, no private info required).',
    'campus_missions', 'solo', 'medium', 35, null, 150,
    '["Find a classmate from a different department or club.","Ask what project, research, or creative piece they are most excited about right now.","Write down 3 concrete things you learned that changed how you think about your own field."]'::jsonb,
    '[]'::jsonb,
    'review', '{text}', 1, 1, null, false, true, 'bridge_builder', 'Bridge Builder'
  ),
  (
    'quest_quantum_meme',
    'quantum-computing-analogy',
    'Explain a Hard Concept Like a Sleep-Deprived Comic',
    'Turn quantum superposition, Git rebasing, or Big-O notation into a razor-sharp analogy or meme.',
    'If you can make a brutal lecture topic genuinely funny AND technically accurate in under 30 seconds of reading, you actually understand it. Submit your written analogy, poster, or original meme.',
    'creative_chaos', 'solo', 'starter', 20, null, 120,
    '["Choose one notoriously confusing technical or academic concept.","Create either a punchy 1-paragraph analogy or an original visual meme/diagram.","Make sure the underlying science or logic still holds up."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,image}', 1, 1, null, false, true, 'chaos_sage', 'Creative Catalyst'
  ),
  (
    'quest_weird_dorm_invention',
    'strangest-useful-dorm-invention',
    'Invent the Strangest Useful Dorm Gadget',
    'Pitch an eccentric, slightly unhinged invention that solves a real late-night dorm problem.',
    'Sketch it on notebook paper, mock it up in CAD/Figma, or write a mini patent brief. Bonus points for naming the failure modes honestly.',
    'creative_chaos', 'event', 'starter', 25, null, 130,
    '["Identify an absurdly specific dorm or exam-week annoyance.","Sketch or describe your invention, how it works, and its funniest limitation.","Upload a photo of your sketch or submit your mini patent pitch."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,image,file}', 1, 1, now() + interval '10 days', false, true, 'mad_inventor', 'Dorm Inventor'
  ),
  (
    'quest_readme_glowup',
    'github-readme-glowup',
    'The Portfolio README Glow-Up',
    'Transform one messy class repo into a crisp, recruiter-ready showcase with real setup docs.',
    'Most student projects die as undocumented folders named `final_v3`. Pick one project you built, write a clear problem statement, add screenshots or a live link, document local setup steps, and explain one technical decision you are proud of.',
    'career_xp', 'solo', 'medium', 40, null, 190,
    '["Pick an existing coding, design, or research project you created.","Add a clean overview, screenshots/demo, architecture notes, and how to run it.","Submit the repository or portfolio URL plus a summary of what you improved."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,link,image}', 1, 1, null, false, true, 'portfolio_pro', 'Portfolio Architect'
  ),
  (
    'quest_dsa_walkthrough',
    'interview-whiteboard-breakdown',
    'Interview Whiteboard Breakdown',
    'Solve a real interview-level DSA problem and explain the intuition so a sophomore can master it.',
    'Skip copy-pasting solutions. Take a classic problem (sliding window, topological sort, dynamic programming, or LRU cache), compare the brute-force vs optimal approach, and walk through time/space complexity clearly.',
    'career_xp', 'weekly', 'hard', 45, null, 210,
    '["Choose a medium or hard interview problem.","Document the brute-force approach, the key insight, and the optimal complexity.","Submit your written breakdown or link to your clean notes/code."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,link,file}', 1, 1, now() + interval '6 days', false, true, 'algo_mentor', 'Algorithm Mentor'
  ),
  (
    'quest_two_major_jam',
    'two-major-mini-jam',
    'Two-Major Weekend Mini-Jam',
    'Team up with a classmate from another department to create one small thing together.',
    'Form a 2-to-3 person quest squad and build a mini study guide, micro-app, zine, or campus tool combining two different disciplines. When your team submission is approved, every teammate earns full XP.',
    'social_quests', 'team', 'medium', 90, null, 260,
    '["Create a team below and share the invite code (or invite a classmate directly).","Agree on a tiny 90-minute deliverable that uses both of your strengths.","Submit the finished link, file, or write-up along with who handled what."]'::jsonb,
    '[]'::jsonb,
    'review', '{text,link,image,file}', 2, 3, now() + interval '14 days', false, true, 'squad_shipper', 'Cross-Campus Collaborator'
  )
on conflict (id) do nothing;

-- Seed server-side verified puzzle answers for the 3 interactive auto_puzzle quests
insert into public.quest_stage_answers (quest_id, stage_id, accepted_answers)
values
  ('quest_midnight_cipher', 'stage_1', array['campus']),
  ('quest_midnight_cipher', 'stage_2', array['note']),
  ('quest_midnight_cipher', 'stage_3', array['quest']),
  ('quest_off_by_one', 'stage_1', array['-1', 'minus 1', 'negative 1']),
  ('quest_off_by_one', 'stage_2', array['o(n^2)', 'o(n2)', 'o(n*n)', 'n^2']),
  ('quest_packet_ghost', 'stage_1', array['signal']),
  ('quest_packet_ghost', 'stage_2', array['key'])
on conflict (quest_id, stage_id) do nothing;

-- ----------------------------------------------------------------------------
-- 8. Grants, Realtime Publication & Schema Cache Reload
-- ----------------------------------------------------------------------------

grant select, insert, update, delete on
  public.quests,
  public.quest_stage_answers,
  public.quest_teams,
  public.quest_team_members,
  public.quest_participants,
  public.quest_submissions,
  public.quest_xp_ledger,
  public.user_quest_stats,
  public.call_sessions,
  public.call_signals
  to authenticated;

grant all on
  public.quests,
  public.quest_stage_answers,
  public.quest_teams,
  public.quest_team_members,
  public.quest_participants,
  public.quest_submissions,
  public.quest_xp_ledger,
  public.user_quest_stats,
  public.call_sessions,
  public.call_signals
  to service_role;

grant execute on function public.is_quest_admin() to authenticated;
grant execute on function public.verify_quest_stage_answer(text, text, text) to authenticated;
grant execute on function public.submit_quest_work(text, text, text, text, text, text) to authenticated;
grant execute on function public.review_quest_submission(text, text, text) to authenticated;
grant execute on function public.set_quest_leaderboard_opt_in(boolean) to authenticated;
grant execute on function public.create_quest_team(text, text) to authenticated;
grant execute on function public.join_quest_team(text) to authenticated;
grant execute on function public.start_audio_call(text, uuid) to authenticated;
grant execute on function public.respond_to_audio_call(text, text, text) to authenticated;

do $$
declare
  tbl text;
  new_realtime_tables text[] := array[
    'quests',
    'quest_participants',
    'quest_submissions',
    'quest_teams',
    'quest_team_members',
    'user_quest_stats',
    'call_sessions',
    'call_signals'
  ];
begin
  foreach tbl in array new_realtime_tables loop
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
