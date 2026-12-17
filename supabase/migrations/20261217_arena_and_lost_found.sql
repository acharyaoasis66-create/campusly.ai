-- ============================================================================
-- Campusly — Campus Arena Upgrade & College Lost & Found Migration
--
-- Idempotent, backward-compatible migration safe to run on an existing
-- Campusly Supabase database without resetting existing tables or user data.
--
-- Includes:
--   PART 1 — VERIFIED COLLEGE AFFILIATION FLAGS (anti-impersonation)
--   PART 2 — CAMPUS ARENA SERVER-AUTHORITATIVE TABLES, HOT TAKES, DAILY CHALLENGE
--            ANTI-DUPLICATE LEDGER, SCORE VALIDATION RPCS & LEADERBOARDS
--   PART 3 — CAMPUSLY LOST & FOUND LISTINGS, MEDIA GALLERY, INQUIRIES,
--            RLS POLICIES & STORAGE DELETION QUEUE INTEGRATION
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PART 1: Protected College Verification Flag on Profiles
-- ----------------------------------------------------------------------------

alter table public.profiles
  add column if not exists college_verified boolean not null default false,
  add column if not exists verified_college_domain text not null default '';

-- Automatically verify academic email domains (.edu, .ac.*, .edu.*) on profile insert/update
-- while preventing clients from self-escalating college_verified = true.
create or replace function public.protect_profile_college_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := '';
  v_domain text := '';
  v_is_academic boolean := false;
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  select lower(coalesce(u.email, '')) into v_email
  from auth.users u
  where u.id = new.id;

  if position('@' in v_email) > 0 then
    v_domain := split_part(v_email, '@', 2);
    v_is_academic := (
      v_domain ~ '\.edu$'
      or v_domain ~ '\.edu\.[a-z]{2,4}$'
      or v_domain ~ '\.ac\.[a-z]{2,4}$'
    );
  end if;

  if tg_op = 'INSERT' then
    new.college_verified := v_is_academic and char_length(trim(coalesce(new.college, ''))) >= 2;
    new.verified_college_domain := case when new.college_verified then v_domain else '' end;
    return new;
  end if;

  if new.college_verified is distinct from old.college_verified
     or new.verified_college_domain is distinct from old.verified_college_domain then
    if not v_is_academic then
      new.college_verified := old.college_verified;
      new.verified_college_domain := old.verified_college_domain;
    end if;
  end if;

  -- If user edits their college name away from an unverified/self-reported value,
  -- only keep college_verified true if academic domain backs it.
  if new.college is distinct from old.college and not v_is_academic then
    new.college_verified := false;
    new.verified_college_domain := '';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_college_verification on public.profiles;
create trigger trg_protect_profile_college_verification
  before insert or update on public.profiles
  for each row execute function public.protect_profile_college_verification();

-- Backfill academic-domain users cleanly
update public.profiles p
set
  college_verified = true,
  verified_college_domain = split_part(lower(u.email), '@', 2)
from auth.users u
where p.id = u.id
  and char_length(trim(coalesce(p.college, ''))) >= 2
  and (
    lower(u.email) ~ '@[^@]+\.edu$'
    or lower(u.email) ~ '@[^@]+\.edu\.[a-z]{2,4}$'
    or lower(u.email) ~ '@[^@]+\.ac\.[a-z]{2,4}$'
  );

-- ----------------------------------------------------------------------------
-- PART 2: Campus Arena — Hot Takes, Daily Challenge, Score Validation & Ranks
-- ----------------------------------------------------------------------------

create table if not exists public.arena_hot_takes (
  id text primary key,
  prompt text not null check (char_length(trim(prompt)) between 10 and 220),
  category text not null check (category in ('Campus Life', 'Tech & Careers', 'Dorm Debates', 'Pop Culture')),
  author_id uuid references public.profiles(id) on delete set null,
  author_name text not null default 'Campus Pulse',
  agree_votes integer not null default 0 check (agree_votes >= 0),
  cap_votes integer not null default 0 check (cap_votes >= 0),
  is_community boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_arena_hot_takes_created on public.arena_hot_takes (created_at desc);

create table if not exists public.arena_hot_take_votes (
  take_id text not null references public.arena_hot_takes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  choice text not null check (choice in ('agree', 'cap')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (take_id, user_id)
);

create index if not exists idx_arena_hot_take_votes_user on public.arena_hot_take_votes (user_id, created_at desc);

create table if not exists public.arena_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  display_name text not null default 'Student',
  username text not null default 'student',
  avatar_url text not null default '',
  college_name text not null default '',
  college_verified boolean not null default false,
  total_xp integer not null default 0 check (total_xp >= 0),
  weekly_xp integer not null default 0 check (weekly_xp >= 0),
  daily_xp integer not null default 0 check (daily_xp >= 0),
  daily_date date not null default current_date,
  week_start date not null default date_trunc('week', current_date)::date,
  daily_streak integer not null default 0 check (daily_streak >= 0),
  best_daily_streak integer not null default 0 check (best_daily_streak >= 0),
  last_challenge_date date,
  takes_voted integer not null default 0 check (takes_voted >= 0),
  best_hot_takes_streak integer not null default 0 check (best_hot_takes_streak >= 0),
  best_2048_score integer not null default 0 check (best_2048_score >= 0),
  best_2048_tile integer not null default 0 check (best_2048_tile >= 0),
  best_blitz_score integer not null default 0 check (best_blitz_score >= 0),
  best_blitz_streak integer not null default 0 check (best_blitz_streak >= 0),
  duel_wins integer not null default 0 check (duel_wins >= 0),
  duel_matches integer not null default 0 check (duel_matches >= 0),
  fastest_reflex_ms integer,
  show_on_leaderboard boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists idx_arena_profiles_total_xp on public.arena_profiles (show_on_leaderboard, total_xp desc);
create index if not exists idx_arena_profiles_weekly_xp on public.arena_profiles (show_on_leaderboard, week_start, weekly_xp desc);
create index if not exists idx_arena_profiles_daily_xp on public.arena_profiles (show_on_leaderboard, daily_date, daily_xp desc);
create index if not exists idx_arena_profiles_college on public.arena_profiles (lower(college_name), college_verified, total_xp desc);

create table if not exists public.arena_score_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  game_mode text not null check (game_mode in ('hot_takes', '2048', 'blitz', 'duel', 'daily_challenge')),
  raw_score integer not null default 0,
  validated_xp integer not null check (validated_xp between 0 and 250),
  metric_extra integer not null default 0,
  challenge_date date,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Hard uniqueness preventing duplicate daily challenge claims on the same UTC day
create unique index if not exists uq_arena_daily_challenge_claim
  on public.arena_score_events (user_id, challenge_date)
  where game_mode = 'daily_challenge' and challenge_date is not null;

create index if not exists idx_arena_score_events_rate
  on public.arena_score_events (user_id, game_mode, created_at desc);

-- Seed Starter Hot Takes (zero fake users, real campus prompts)
insert into public.arena_hot_takes (id, prompt, category, author_name, agree_votes, cap_votes, is_community)
values
  ('take_8am_trap', '8:00 AM lectures should automatically count as extra credit for showing up.', 'Campus Life', 'Campus Pulse', 184, 38, false),
  ('take_group_projects', 'Doing a group project alone at 2 AM is actually less stressful than chasing 4 teammates.', 'Campus Life', 'Campus Pulse', 162, 54, false),
  ('take_iced_coffee', 'Iced coffee tastes noticeably better during winter exam week than in July.', 'Dorm Debates', 'Campus Pulse', 141, 89, false),
  ('take_dsa_interviews', 'Memorizing 150 LeetCode problems barely predicts how good someone is on a real product team.', 'Tech & Careers', 'Campus Pulse', 196, 44, false),
  ('take_library_floors', 'The top floor of the library is strictly for panicked typing, zero whispering allowed.', 'Campus Life', 'Campus Pulse', 173, 29, false),
  ('take_hostel_maggi', 'Midnight noodles with roommates taste better than any restaurant meal under $25.', 'Dorm Debates', 'Campus Pulse', 168, 61, false),
  ('take_dark_mode', 'Anyone using Light Mode in an IDE after midnight should have their commit privileges paused.', 'Tech & Careers', 'Campus Pulse', 155, 77, false),
  ('take_attendance', 'Mandatory 75% attendance hurts self-learners more than it helps distracted students.', 'Campus Life', 'Campus Pulse', 204, 36, false),
  ('take_hackathons', 'Free pizza and hoodies are half the reason people sign up for 36-hour hackathons.', 'Tech & Careers', 'Campus Pulse', 149, 83, false),
  ('take_slides_pdf', 'Professors who ban laptops and still read word-for-word off slides are testing our patience.', 'Campus Life', 'Campus Pulse', 211, 27, false),
  ('take_pineapple_pizza', 'Pineapple on late-night fest pizza is completely valid and people just hate fun.', 'Dorm Debates', 'Campus Pulse', 88, 134, false),
  ('take_voice_notes', 'Sending a 4-minute voice note instead of 2 sentences of text should be a campus felony.', 'Pop Culture', 'Campus Pulse', 171, 58, false),
  ('take_tabs_open', 'Having 47 browser tabs open during finals week is a legitimate productivity system.', 'Campus Life', 'Campus Pulse', 159, 64, false),
  ('take_ai_notes', 'Clean handwritten cheat-sheets still beat passive PDF highlighting before an exam.', 'Campus Life', 'Campus Pulse', 166, 51, false),
  ('take_startup_idea', 'Every CS sophomore goes through a phase of pitching a "campus rideshare or food app."', 'Tech & Careers', 'Campus Pulse', 192, 31, false),
  ('take_spotify_wrapped', 'Studying with video game soundtracks beats lo-fi hip hop when a deadline is under 3 hours away.', 'Pop Culture', 'Campus Pulse', 132, 91, false),
  ('take_canteen_chai', 'Canteen chai/coffee tastes 10x better right after surviving a brutal viva or lab exam.', 'Dorm Debates', 'Campus Pulse', 205, 19, false),
  ('take_friday_classes', 'Friday classes after 2 PM are basically attendance-only ghost towns.', 'Campus Life', 'Campus Pulse', 198, 26, false),
  ('take_open_book', 'Open-book exams are secretly ten times harder than closed-book memory tests.', 'Campus Life', 'Campus Pulse', 189, 33, false),
  ('take_lab_partners', 'A reliable lab partner is rarer and more valuable than a 9.5 CGPA.', 'Campus Life', 'Campus Pulse', 177, 41, false),
  ('take_internship_ghosting', 'Companies that make students take a 3-hour coding test should at least send a real rejection email.', 'Tech & Careers', 'Campus Pulse', 228, 14, false),
  ('take_hostel_wifi', 'Campus Wi-Fi speed drops precisely 15 minutes before every assignment submission deadline.', 'Dorm Debates', 'Campus Pulse', 214, 22, false),
  ('take_front_row', 'Sitting in the second-to-last row is the mathematically optimal lecture seat.', 'Campus Life', 'Campus Pulse', 169, 48, false),
  ('take_dual_monitors', 'Once you code on a second monitor in college, going back to a single 13-inch screen feels claustrophobic.', 'Tech & Careers', 'Campus Pulse', 191, 35, false)
on conflict (id) do nothing;

-- Atomic Hot Take Voting RPC (prevents vote spamming, updates real tallies & returns consensus)
create or replace function public.vote_arena_hot_take(
  p_take_id text,
  p_choice text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing text;
  v_take public.arena_hot_takes%rowtype;
  v_agree integer;
  v_cap integer;
  v_majority text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_choice not in ('agree', 'cap') then
    raise exception 'Invalid choice';
  end if;

  select * into v_take from public.arena_hot_takes where id = p_take_id for update;
  if not found then
    raise exception 'Hot take not found';
  end if;

  select choice into v_existing
  from public.arena_hot_take_votes
  where take_id = p_take_id and user_id = v_uid;

  if v_existing is null then
    insert into public.arena_hot_take_votes (take_id, user_id, choice)
    values (p_take_id, v_uid, p_choice);

    update public.arena_hot_takes
    set
      agree_votes = agree_votes + case when p_choice = 'agree' then 1 else 0 end,
      cap_votes = cap_votes + case when p_choice = 'cap' then 1 else 0 end
    where id = p_take_id
    returning * into v_take;
  elsif v_existing <> p_choice then
    update public.arena_hot_take_votes
    set choice = p_choice, updated_at = now()
    where take_id = p_take_id and user_id = v_uid;

    update public.arena_hot_takes
    set
      agree_votes = greatest(0, agree_votes + case when p_choice = 'agree' then 1 else -1 end),
      cap_votes = greatest(0, cap_votes + case when p_choice = 'cap' then 1 else -1 end)
    where id = p_take_id
    returning * into v_take;
  end if;

  v_agree := v_take.agree_votes;
  v_cap := v_take.cap_votes;
  v_majority := case when v_agree >= v_cap then 'agree' else 'cap' end;

  return jsonb_build_object(
    'takeId', v_take.id,
    'agreeVotes', v_agree,
    'capVotes', v_cap,
    'agreePct', round((v_agree::numeric / greatest(1, v_agree + v_cap)) * 100)::int,
    'matchedMajority', (p_choice = v_majority),
    'alreadyVoted', (v_existing is not null)
  );
end;
$$;

-- Server-Validated Arena Score & Daily Challenge Submission RPC
create or replace function public.submit_arena_game_run(
  p_game_mode text,
  p_score integer default 0,
  p_streak integer default 0,
  p_max_tile integer default 0,
  p_reaction_ms integer default null,
  p_won boolean default false,
  p_is_daily_challenge boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_arena public.arena_profiles%rowtype;
  v_today date := (now() at time zone 'utc')::date;
  v_week date := date_trunc('week', (now() at time zone 'utc')::date)::date;
  v_recent_count integer := 0;
  v_xp_earned integer := 0;
  v_daily_bonus_xp integer := 0;
  v_daily_claimed_now boolean := false;
  v_daily_mode text;
  v_daily_met boolean := false;
  v_clean_score integer := greatest(0, coalesce(p_score, 0));
  v_clean_streak integer := greatest(0, coalesce(p_streak, 0));
  v_clean_tile integer := greatest(0, coalesce(p_max_tile, 0));
  v_clean_ms integer := p_reaction_ms;
  v_next_daily_xp integer;
  v_next_weekly_xp integer;
  v_next_streak integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_game_mode not in ('hot_takes', '2048', 'blitz', 'duel') then
    raise exception 'Unsupported Arena game mode';
  end if;

  -- Rate limit: reject rapid bot flooding (> 18 validated submissions in last 60s)
  select count(*)::int into v_recent_count
  from public.arena_score_events
  where user_id = v_uid
    and created_at >= now() - interval '60 seconds';

  if v_recent_count >= 18 then
    raise exception 'Slow down — too many Arena submissions in a short window.';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profile not found';
  end if;

  -- Plausibility bounds & server-side XP computation per mode
  if p_game_mode = 'hot_takes' then
    v_clean_streak := least(v_clean_streak, 100);
    v_clean_score := least(v_clean_score, 30);
    v_xp_earned := case when p_won then 15 + least(15, v_clean_streak * 2) else 10 end;
  elsif p_game_mode = '2048' then
    if v_clean_score > 160000 or v_clean_tile > 8192 then
      raise exception '2048 score outside valid game limits';
    end if;
    v_xp_earned := least(75, greatest(6, v_clean_score / 110));
  elsif p_game_mode = 'blitz' then
    if v_clean_score > 6500 or v_clean_streak > 65 then
      raise exception 'Blitz score outside valid 60s game limits';
    end if;
    v_xp_earned := least(95, greatest(10, v_clean_score / 24));
  elsif p_game_mode = 'duel' then
    if v_clean_ms is not null and (v_clean_ms < 75 or v_clean_ms > 9999) then
      v_clean_ms := null;
    end if;
    v_xp_earned := case when p_won then 45 else 18 end;
  end if;

  -- Upsert arena_profiles row cleanly locked
  insert into public.arena_profiles (
    user_id, display_name, username, avatar_url, college_name, college_verified, daily_date, week_start
  )
  values (
    v_uid,
    coalesce(nullif(trim(v_prof.display_name), ''), 'Student'),
    coalesce(nullif(trim(v_prof.username), ''), 'student'),
    coalesce(v_prof.avatar_url, ''),
    coalesce(trim(v_prof.college), ''),
    coalesce(v_prof.college_verified, false),
    v_today,
    v_week
  )
  on conflict (user_id) do nothing;

  select * into v_arena from public.arena_profiles where user_id = v_uid for update;

  -- Record the validated run event
  insert into public.arena_score_events (
    user_id, game_mode, raw_score, validated_xp, metric_extra, metadata
  )
  values (
    v_uid,
    p_game_mode,
    v_clean_score,
    v_xp_earned,
    greatest(v_clean_streak, v_clean_tile),
    jsonb_build_object('won', p_won, 'reactionMs', v_clean_ms)
  );

  -- Evaluate rotating Daily Challenge completion (deterministic by UTC day index)
  v_daily_mode := case mod((v_today - date '2026-01-01'), 4)
    when 0 then 'hot_takes'
    when 1 then '2048'
    when 2 then 'blitz'
    else 'duel'
  end;

  if p_is_daily_challenge or p_game_mode = v_daily_mode then
    v_daily_met := case v_daily_mode
      when 'hot_takes' then v_clean_streak >= 3
      when '2048' then (v_clean_tile >= 256 or v_clean_score >= 1800)
      when 'blitz' then v_clean_score >= 350
      when 'duel' then p_won = true
      else false
    end;

    if v_daily_met and not exists (
      select 1 from public.arena_score_events
      where user_id = v_uid
        and game_mode = 'daily_challenge'
        and challenge_date = v_today
    ) then
      v_daily_bonus_xp := case v_daily_mode
        when 'hot_takes' then 80
        when '2048' then 90
        when 'blitz' then 95
        else 85
      end;

      insert into public.arena_score_events (
        user_id, game_mode, raw_score, validated_xp, challenge_date, metadata
      )
      values (
        v_uid,
        'daily_challenge',
        v_clean_score,
        v_daily_bonus_xp,
        v_today,
        jsonb_build_object('challengeMode', v_daily_mode)
      )
      on conflict do nothing;

      if found then
        v_daily_claimed_now := true;
      else
        v_daily_bonus_xp := 0;
      end if;
    end if;
  end if;

  v_next_daily_xp := case when v_arena.daily_date = v_today then v_arena.daily_xp else 0 end + v_xp_earned + v_daily_bonus_xp;
  v_next_weekly_xp := case when v_arena.week_start = v_week then v_arena.weekly_xp else 0 end + v_xp_earned + v_daily_bonus_xp;

  if v_arena.last_challenge_date = v_today then
    v_next_streak := greatest(1, v_arena.daily_streak);
  elsif v_arena.last_challenge_date = (v_today - 1) then
    v_next_streak := v_arena.daily_streak + 1;
  else
    v_next_streak := 1;
  end if;

  update public.arena_profiles
  set
    display_name = coalesce(nullif(trim(v_prof.display_name), ''), display_name),
    username = coalesce(nullif(trim(v_prof.username), ''), username),
    avatar_url = coalesce(v_prof.avatar_url, ''),
    -- Lock verified college immediately; preserve existing college for self-reported users unless blank
    college_name = case
      when v_prof.college_verified then coalesce(trim(v_prof.college), '')
      when coalesce(trim(college_name), '') = '' then coalesce(trim(v_prof.college), '')
      else college_name
    end,
    college_verified = case
      when v_prof.college_verified then true
      else college_verified
    end,
    total_xp = total_xp + v_xp_earned + v_daily_bonus_xp,
    daily_xp = v_next_daily_xp,
    weekly_xp = v_next_weekly_xp,
    daily_date = v_today,
    week_start = v_week,
    daily_streak = v_next_streak,
    best_daily_streak = greatest(best_daily_streak, v_next_streak),
    last_challenge_date = v_today,
    takes_voted = takes_voted + case when p_game_mode = 'hot_takes' then 1 else 0 end,
    best_hot_takes_streak = greatest(best_hot_takes_streak, case when p_game_mode = 'hot_takes' then v_clean_streak else 0 end),
    best_2048_score = greatest(best_2048_score, case when p_game_mode = '2048' then v_clean_score else 0 end),
    best_2048_tile = greatest(best_2048_tile, case when p_game_mode = '2048' then v_clean_tile else 0 end),
    best_blitz_score = greatest(best_blitz_score, case when p_game_mode = 'blitz' then v_clean_score else 0 end),
    best_blitz_streak = greatest(best_blitz_streak, case when p_game_mode = 'blitz' then v_clean_streak else 0 end),
    duel_wins = duel_wins + case when p_game_mode = 'duel' and p_won then 1 else 0 end,
    duel_matches = duel_matches + case when p_game_mode = 'duel' then 1 else 0 end,
    fastest_reflex_ms = case
      when v_clean_ms is not null and v_clean_ms < 2000 then
        case when fastest_reflex_ms is null then v_clean_ms else least(fastest_reflex_ms, v_clean_ms) end
      else fastest_reflex_ms
    end,
    updated_at = now()
  where user_id = v_uid
  returning * into v_arena;

  return jsonb_build_object(
    'xpEarned', v_xp_earned,
    'dailyBonusXp', v_daily_bonus_xp,
    'dailyChallengeClaimedNow', v_daily_claimed_now,
    'dailyChallengeMode', v_daily_mode,
    'dailyChallengeCompleted', exists (
      select 1 from public.arena_score_events
      where user_id = v_uid and game_mode = 'daily_challenge' and challenge_date = v_today
    ),
    'profile', row_to_json(v_arena)
  );
end;
$$;

-- Leaderboard Query RPC (Daily, Weekly, All-Time, Friends, College Rankings)
create or replace function public.get_arena_leaderboards(
  p_scope text default 'weekly',
  p_college text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'utc')::date;
  v_week date := date_trunc('week', (now() at time zone 'utc')::date)::date;
  v_entries jsonb := '[]'::jsonb;
  v_colleges jsonb := '[]'::jsonb;
  v_daily_completed boolean := false;
  v_daily_mode text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_daily_mode := case mod((v_today - date '2026-01-01'), 4)
    when 0 then 'hot_takes'
    when 1 then '2048'
    when 2 then 'blitz'
    else 'duel'
  end;

  select exists (
    select 1 from public.arena_score_events
    where user_id = v_uid and game_mode = 'daily_challenge' and challenge_date = v_today
  ) into v_daily_completed;

  if p_scope = 'daily' then
    select coalesce(jsonb_agg(row_data), '[]'::jsonb) into v_entries
    from (
      select jsonb_build_object(
        'userId', ap.user_id,
        'displayName', ap.display_name,
        'username', ap.username,
        'avatarUrl', ap.avatar_url,
        'collegeName', ap.college_name,
        'collegeVerified', ap.college_verified,
        'xp', case when ap.daily_date = v_today then ap.daily_xp else 0 end,
        'dailyStreak', ap.daily_streak,
        'bestScore', greatest(ap.best_blitz_score, ap.best_2048_score),
        'isSelf', (ap.user_id = v_uid)
      ) as row_data
      from public.arena_profiles ap
      where (ap.show_on_leaderboard = true or ap.user_id = v_uid)
        and ap.daily_date = v_today
        and ap.daily_xp > 0
      order by ap.daily_xp desc, ap.updated_at asc
      limit 40
    ) sub;
  elsif p_scope = 'weekly' then
    select coalesce(jsonb_agg(row_data), '[]'::jsonb) into v_entries
    from (
      select jsonb_build_object(
        'userId', ap.user_id,
        'displayName', ap.display_name,
        'username', ap.username,
        'avatarUrl', ap.avatar_url,
        'collegeName', ap.college_name,
        'collegeVerified', ap.college_verified,
        'xp', case when ap.week_start = v_week then ap.weekly_xp else 0 end,
        'dailyStreak', ap.daily_streak,
        'bestScore', greatest(ap.best_blitz_score, ap.best_2048_score),
        'isSelf', (ap.user_id = v_uid)
      ) as row_data
      from public.arena_profiles ap
      where (ap.show_on_leaderboard = true or ap.user_id = v_uid)
        and ap.week_start = v_week
        and ap.weekly_xp > 0
      order by ap.weekly_xp desc, ap.updated_at asc
      limit 40
    ) sub;
  elsif p_scope = 'friends' then
    select coalesce(jsonb_agg(row_data), '[]'::jsonb) into v_entries
    from (
      select jsonb_build_object(
        'userId', ap.user_id,
        'displayName', ap.display_name,
        'username', ap.username,
        'avatarUrl', ap.avatar_url,
        'collegeName', ap.college_name,
        'collegeVerified', ap.college_verified,
        'xp', ap.total_xp,
        'dailyStreak', ap.daily_streak,
        'bestScore', greatest(ap.best_blitz_score, ap.best_2048_score),
        'isSelf', (ap.user_id = v_uid)
      ) as row_data
      from public.arena_profiles ap
      where ap.user_id = v_uid
         or exists (
           select 1 from public.follows f
           where f.follower_id = v_uid
             and f.target_id = ap.user_id
             and f.status = 'accepted'
         )
      order by ap.total_xp desc, ap.updated_at asc
      limit 40
    ) sub;
  elsif p_scope = 'college' then
    -- College standings (prioritizes verified college players cleanly and distinguishes self-reported)
    select coalesce(jsonb_agg(c_row), '[]'::jsonb) into v_colleges
    from (
      select jsonb_build_object(
        'collegeName', min(trim(ap.college_name)),
        'verifiedPlayers', count(*) filter (where ap.college_verified = true)::int,
        'totalPlayers', count(*)::int,
        'verifiedXp', coalesce(sum(ap.total_xp) filter (where ap.college_verified = true), 0)::int,
        'totalXp', sum(ap.total_xp)::int
      ) as c_row
      from public.arena_profiles ap
      where trim(ap.college_name) <> ''
        and ap.show_on_leaderboard = true
      group by lower(trim(ap.college_name))
      order by verified_xp desc, total_xp desc
      limit 25
    ) col_sub;

    select coalesce(jsonb_agg(row_data), '[]'::jsonb) into v_entries
    from (
      select jsonb_build_object(
        'userId', ap.user_id,
        'displayName', ap.display_name,
        'username', ap.username,
        'avatarUrl', ap.avatar_url,
        'collegeName', ap.college_name,
        'collegeVerified', ap.college_verified,
        'xp', ap.total_xp,
        'dailyStreak', ap.daily_streak,
        'bestScore', greatest(ap.best_blitz_score, ap.best_2048_score),
        'isSelf', (ap.user_id = v_uid)
      ) as row_data
      from public.arena_profiles ap
      where (ap.show_on_leaderboard = true or ap.user_id = v_uid)
        and trim(ap.college_name) <> ''
        and (
          p_college is null
          or trim(p_college) = ''
          or lower(trim(ap.college_name)) = lower(trim(p_college))
        )
      order by ap.college_verified desc, ap.total_xp desc, ap.updated_at asc
      limit 40
    ) sub;
  else
    select coalesce(jsonb_agg(row_data), '[]'::jsonb) into v_entries
    from (
      select jsonb_build_object(
        'userId', ap.user_id,
        'displayName', ap.display_name,
        'username', ap.username,
        'avatarUrl', ap.avatar_url,
        'collegeName', ap.college_name,
        'collegeVerified', ap.college_verified,
        'xp', ap.total_xp,
        'dailyStreak', ap.daily_streak,
        'bestScore', greatest(ap.best_blitz_score, ap.best_2048_score),
        'isSelf', (ap.user_id = v_uid)
      ) as row_data
      from public.arena_profiles ap
      where ap.show_on_leaderboard = true or ap.user_id = v_uid
      order by ap.total_xp desc, ap.updated_at asc
      limit 40
    ) sub;
  end if;

  return jsonb_build_object(
    'scope', p_scope,
    'dailyChallengeMode', v_daily_mode,
    'dailyChallengeDate', v_today,
    'dailyChallengeCompleted', v_daily_completed,
    'entries', v_entries,
    'colleges', v_colleges
  );
end;
$$;

alter table public.arena_hot_takes enable row level security;
alter table public.arena_hot_take_votes enable row level security;
alter table public.arena_profiles enable row level security;
alter table public.arena_score_events enable row level security;

drop policy if exists "arena_hot_takes_select_auth" on public.arena_hot_takes;
create policy "arena_hot_takes_select_auth" on public.arena_hot_takes
  for select to authenticated using (true);

drop policy if exists "arena_hot_takes_insert_own" on public.arena_hot_takes;
create policy "arena_hot_takes_insert_own" on public.arena_hot_takes
  for insert to authenticated
  with check (author_id = auth.uid() and is_community = true);

drop policy if exists "arena_hot_take_votes_select_own" on public.arena_hot_take_votes;
create policy "arena_hot_take_votes_select_own" on public.arena_hot_take_votes
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "arena_profiles_select_visible" on public.arena_profiles;
create policy "arena_profiles_select_visible" on public.arena_profiles
  for select to authenticated
  using (user_id = auth.uid() or show_on_leaderboard = true or public.is_quest_admin());

drop policy if exists "arena_score_events_select_own" on public.arena_score_events;
create policy "arena_score_events_select_own" on public.arena_score_events
  for select to authenticated using (user_id = auth.uid() or public.is_quest_admin());

grant select, insert on public.arena_hot_takes to authenticated;
grant select on public.arena_hot_take_votes to authenticated;
grant select on public.arena_profiles to authenticated;
grant select on public.arena_score_events to authenticated;

grant execute on function public.vote_arena_hot_take(text, text) to authenticated;
grant execute on function public.submit_arena_game_run(text, integer, integer, integer, integer, boolean, boolean) to authenticated;
grant execute on function public.get_arena_leaderboards(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- PART 3: Campusly Lost & Found Tables, RLS & Storage Cleanup Integration
-- ----------------------------------------------------------------------------

create table if not exists public.lost_found_listings (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_type text not null check (listing_type in ('lost', 'found')),
  item_name text not null check (char_length(trim(item_name)) between 2 and 120),
  category text not null check (
    category in (
      'electronics',
      'wallets_money',
      'id_cards_documents',
      'books_stationery',
      'clothing_accessories',
      'keys',
      'bags',
      'jewellery',
      'other'
    )
  ),
  college_name text not null check (char_length(trim(college_name)) between 2 and 120),
  college_verified boolean not null default false,
  location text not null default '' check (char_length(location) <= 160),
  event_date date not null default current_date,
  description text not null check (char_length(trim(description)) between 5 and 2000),
  additional_details text not null default '' check (char_length(additional_details) <= 600),
  status text not null default 'active' check (status in ('active', 'resolved', 'closed')),
  owner_display_name text not null default '',
  owner_username text not null default '',
  owner_avatar_url text not null default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_lost_found_active_created
  on public.lost_found_listings (status, listing_type, created_at desc);

create index if not exists idx_lost_found_college_created
  on public.lost_found_listings (lower(college_name), status, created_at desc);

create index if not exists idx_lost_found_user_created
  on public.lost_found_listings (user_id, created_at desc);

create table if not exists public.lost_found_media (
  id text primary key,
  listing_id text not null references public.lost_found_listings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  image_url text not null check (char_length(image_url) between 5 and 1024),
  storage_path text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_lost_found_media_listing
  on public.lost_found_media (listing_id, sort_order asc);

create table if not exists public.lost_found_inquiries (
  id text primary key,
  listing_id text not null references public.lost_found_listings(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id text not null,
  created_at timestamptz not null default now(),
  unique (listing_id, sender_id)
);

-- Server-side enforcement: derive owner info + verified college flag from profile on insert/update
-- so users cannot impersonate a verified college on Lost & Found listings.
create or replace function public.enforce_lost_found_ownership_and_college()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prof public.profiles%rowtype;
begin
  select * into v_prof from public.profiles where id = new.user_id;
  if found then
    new.owner_display_name := coalesce(v_prof.display_name, new.owner_display_name);
    new.owner_username := coalesce(v_prof.username, new.owner_username);
    new.owner_avatar_url := coalesce(v_prof.avatar_url, '');
    new.college_verified := (
      coalesce(v_prof.college_verified, false) = true
      and lower(trim(coalesce(v_prof.college, ''))) = lower(trim(coalesce(new.college_name, '')))
    );
  else
    new.college_verified := false;
  end if;

  if new.status in ('resolved', 'closed') and (tg_op = 'INSERT' or old.status = 'active') then
    new.resolved_at := coalesce(new.resolved_at, now());
  elsif new.status = 'active' then
    new.resolved_at := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_enforce_lost_found_ownership on public.lost_found_listings;
create trigger trg_enforce_lost_found_ownership
  before insert or update on public.lost_found_listings
  for each row execute function public.enforce_lost_found_ownership_and_college();

-- Storage Cleanup Trigger for Lost & Found Media
create or replace function public.trg_lost_found_media_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(old.image_url, '') <> '' then
    perform public.enqueue_storage_deletion(old.image_url, old.user_id, 'lost_found_media', old.id);
  end if;
  return old;
end;
$$;

drop trigger if exists trg_lost_found_media_storage_cleanup on public.lost_found_media;
create trigger trg_lost_found_media_storage_cleanup
  after delete on public.lost_found_media
  for each row execute function public.trg_lost_found_media_storage_cleanup();

-- Extend storage reference check so `storage-cleanup` preserves active lost_found_media files
create or replace function public.is_storage_object_referenced(
  p_bucket_id text,
  p_object_path text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_norm text;
  v_ref boolean := false;
begin
  if coalesce(p_bucket_id, '') <> 'campusly-media' then
    return false;
  end if;

  v_norm := public.extract_campusly_media_path(p_object_path);
  if v_norm is null then
    return false;
  end if;

  select exists (
    select 1 from public.profiles
    where (avatar_url <> '' and public.extract_campusly_media_path(avatar_url) = v_norm)
       or (cover_url <> '' and public.extract_campusly_media_path(cover_url) = v_norm)
  ) into v_ref;
  if v_ref then return true; end if;

  select exists (
    select 1 from public.communities
    where cover_url <> '' and public.extract_campusly_media_path(cover_url) = v_norm
  ) into v_ref;
  if v_ref then return true; end if;

  select exists (
    select 1 from public.posts p
    where coalesce(array_length(p.image_urls, 1), 0) > 0
      and exists (
        select 1 from unnest(p.image_urls) u
        where public.extract_campusly_media_path(u) = v_norm
      )
  ) into v_ref;
  if v_ref then return true; end if;

  select exists (
    select 1 from public.stories
    where media_url <> '' and public.extract_campusly_media_path(media_url) = v_norm
  ) into v_ref;
  if v_ref then return true; end if;

  select exists (
    select 1 from public.direct_messages
    where coalesce(is_deleted, false) = false
      and (
        (image_url <> '' and public.extract_campusly_media_path(image_url) = v_norm)
        or (file_url <> '' and public.extract_campusly_media_path(file_url) = v_norm)
      )
  ) into v_ref;
  if v_ref then return true; end if;

  select exists (
    select 1 from public.conversations
    where (coalesce(group_avatar_url, '') <> '' and public.extract_campusly_media_path(group_avatar_url) = v_norm)
       or (
         coalesce(participant_profiles -> '__group_meta' ->> 'avatarUrl', '') <> ''
         and public.extract_campusly_media_path(participant_profiles -> '__group_meta' ->> 'avatarUrl') = v_norm
       )
  ) into v_ref;
  if v_ref then return true; end if;

  select exists (
    select 1 from public.quest_submissions
    where (media_url <> '' and public.extract_campusly_media_path(media_url) = v_norm)
       or (file_url <> '' and public.extract_campusly_media_path(file_url) = v_norm)
  ) into v_ref;
  if v_ref then return true; end if;

  if to_regclass('public.lost_found_media') is not null then
    select exists (
      select 1 from public.lost_found_media
      where image_url <> '' and public.extract_campusly_media_path(image_url) = v_norm
    ) into v_ref;
    if v_ref then return true; end if;
  end if;

  return false;
end;
$$;

-- Atomic Delete Lost & Found Listing RPC (DB + Media + Notifications + Storage Queue)
create or replace function public.delete_lost_found_listing_permanently(p_listing_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.lost_found_listings%rowtype;
  v_media record;
  v_paths text[] := '{}';
  v_p text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_listing
  from public.lost_found_listings
  where id = p_listing_id
  for update;

  if not found then
    return jsonb_build_object('deleted', false, 'queuedPaths', '[]'::jsonb);
  end if;

  if v_listing.user_id <> v_uid and not public.is_quest_admin() then
    raise exception 'Only the listing creator can delete this listing.';
  end if;

  for v_media in
    select image_url
    from public.lost_found_media
    where listing_id = p_listing_id
  loop
    v_p := public.extract_campusly_media_path(v_media.image_url);
    if v_p is not null then
      v_paths := array_append(v_paths, v_p);
    end if;
  end loop;

  delete from public.notifications
  where target_type = 'lost_found' and target_id = p_listing_id;

  -- Cascades lost_found_media -> triggers trg_lost_found_media_storage_cleanup
  delete from public.lost_found_listings where id = p_listing_id;

  return jsonb_build_object(
    'deleted', true,
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

-- RLS Policies for Lost & Found
alter table public.lost_found_listings enable row level security;
alter table public.lost_found_media enable row level security;
alter table public.lost_found_inquiries enable row level security;

drop policy if exists "lost_found_listings_select_auth" on public.lost_found_listings;
create policy "lost_found_listings_select_auth" on public.lost_found_listings
  for select to authenticated
  using (status = 'active' or user_id = auth.uid() or public.is_quest_admin());

drop policy if exists "lost_found_listings_insert_own" on public.lost_found_listings;
create policy "lost_found_listings_insert_own" on public.lost_found_listings
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "lost_found_listings_update_own" on public.lost_found_listings;
create policy "lost_found_listings_update_own" on public.lost_found_listings
  for update to authenticated
  using (user_id = auth.uid() or public.is_quest_admin())
  with check (user_id = auth.uid() or public.is_quest_admin());

drop policy if exists "lost_found_listings_delete_own" on public.lost_found_listings;
create policy "lost_found_listings_delete_own" on public.lost_found_listings
  for delete to authenticated
  using (user_id = auth.uid() or public.is_quest_admin());

drop policy if exists "lost_found_media_select_visible" on public.lost_found_media;
create policy "lost_found_media_select_visible" on public.lost_found_media
  for select to authenticated
  using (
    exists (
      select 1 from public.lost_found_listings l
      where l.id = listing_id
        and (l.status = 'active' or l.user_id = auth.uid() or public.is_quest_admin())
    )
  );

drop policy if exists "lost_found_media_insert_own" on public.lost_found_media;
create policy "lost_found_media_insert_own" on public.lost_found_media
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.lost_found_listings l
      where l.id = listing_id and l.user_id = auth.uid()
    )
  );

drop policy if exists "lost_found_media_delete_own" on public.lost_found_media;
create policy "lost_found_media_delete_own" on public.lost_found_media
  for delete to authenticated
  using (user_id = auth.uid() or public.is_quest_admin());

drop policy if exists "lost_found_inquiries_select_participant" on public.lost_found_inquiries;
create policy "lost_found_inquiries_select_participant" on public.lost_found_inquiries
  for select to authenticated
  using (
    sender_id = auth.uid()
    or exists (
      select 1 from public.lost_found_listings l
      where l.id = listing_id and l.user_id = auth.uid()
    )
  );

drop policy if exists "lost_found_inquiries_insert_own" on public.lost_found_inquiries;
create policy "lost_found_inquiries_insert_own" on public.lost_found_inquiries
  for insert to authenticated
  with check (sender_id = auth.uid());

grant select, insert, update, delete on public.lost_found_listings to authenticated;
grant select, insert, delete on public.lost_found_media to authenticated;
grant select, insert on public.lost_found_inquiries to authenticated;
grant execute on function public.delete_lost_found_listing_permanently(text) to authenticated;

-- Sync live profile avatar/name changes into lost_found_listings & arena_profiles
create or replace function public.sync_profile_changes_to_arena_and_lost_found()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.arena_profiles
  set
    display_name = coalesce(new.display_name, display_name),
    username = coalesce(new.username, username),
    avatar_url = coalesce(new.avatar_url, ''),
    updated_at = now()
  where user_id = new.id;

  update public.lost_found_listings
  set
    owner_display_name = coalesce(new.display_name, owner_display_name),
    owner_username = coalesce(new.username, owner_username),
    owner_avatar_url = coalesce(new.avatar_url, '')
  where user_id = new.id;

  return new;
end;
$$;

drop trigger if exists trg_sync_profile_arena_lost_found on public.profiles;
create trigger trg_sync_profile_arena_lost_found
  after update of display_name, username, avatar_url on public.profiles
  for each row execute function public.sync_profile_changes_to_arena_and_lost_found();

-- Reload PostgREST schema cache cleanly
notify pgrst, 'reload schema';
