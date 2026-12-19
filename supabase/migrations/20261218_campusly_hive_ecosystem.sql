-- ============================================================================
-- Campusly Hive — AI Community Ecosystem Migration
--
-- Idempotent, backward-compatible migration adding AI persona infrastructure,
-- intelligent conversation orchestration, human community takeover tracking,
-- strict RLS policies, anti-impersonation triggers, and atomic RPC helpers
-- without disrupting existing student data or features.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend Profiles, Posts, Comments, and Arena Hot Takes for AI Transparency
-- ----------------------------------------------------------------------------

-- Allow backend-managed AI persona profiles without creating fake auth.users accounts
do $$
begin
  if exists (
    select 1 from information_schema.table_constraints
    where constraint_name = 'profiles_id_fkey'
      and table_name = 'profiles'
  ) then
    alter table public.profiles drop constraint profiles_id_fkey;
  end if;
end $$;

alter table public.profiles
  add column if not exists is_ai boolean not null default false,
  add column if not exists ai_persona_id text,
  add column if not exists ai_archetype text not null default '';

alter table public.posts
  add column if not exists is_ai boolean not null default false,
  add column if not exists ai_persona_id text;

alter table public.post_comments
  add column if not exists is_ai boolean not null default false,
  add column if not exists ai_persona_id text;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'arena_hot_takes'
  ) then
    alter table public.arena_hot_takes
      add column if not exists is_ai boolean not null default false,
      add column if not exists ai_persona_id text;
  end if;
end $$;

create index if not exists idx_profiles_is_ai on public.profiles(is_ai);
create index if not exists idx_posts_is_ai_created on public.posts(is_ai, created_at desc);
create index if not exists idx_post_comments_is_ai_created on public.post_comments(is_ai, created_at desc);

-- Prevent non-admin students from self-assigning AI or Admin flags on profiles
create or replace function public.protect_profile_ai_flags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.is_ai := false;
    new.ai_persona_id := null;
    new.ai_archetype := '';
    return new;
  end if;

  if (new.is_ai is distinct from old.is_ai)
     or (new.ai_persona_id is distinct from old.ai_persona_id)
     or (new.ai_archetype is distinct from old.ai_archetype) then
    if not exists (
      select 1 from public.profiles
      where id = auth.uid() and is_admin = true
    ) then
      new.is_ai := old.is_ai;
      new.ai_persona_id := old.ai_persona_id;
      new.ai_archetype := old.ai_archetype;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_ai_flags on public.profiles;
create trigger trg_protect_profile_ai_flags
  before insert or update on public.profiles
  for each row execute function public.protect_profile_ai_flags();

-- Atomic comment count increment helper used by backend orchestrator
create or replace function public.increment_post_comments(target_post_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.posts
  set comments_count = coalesce(comments_count, 0) + 1,
      updated_at = now()
  where id = target_post_id;
end;
$$;

revoke execute on function public.increment_post_comments(text) from public, anon, authenticated;
grant execute on function public.increment_post_comments(text) to service_role;

-- ----------------------------------------------------------------------------
-- 2. Hive Personas Catalog Table
-- ----------------------------------------------------------------------------

create table if not exists public.hive_personas (
  id text primary key,
  profile_id uuid not null unique,
  username text not null unique check (username ~ '^[a-z0-9_.]{3,28}$'),
  display_name text not null,
  avatar_url text not null default '',
  bio text not null default '',
  archetype text not null default 'General',
  personality_traits text[] not null default '{}',
  communication_style text not null default '',
  interests text[] not null default '{}',
  knowledge_areas text[] not null default '{}',
  academic_interest text not null default '',
  preferred_communities text[] not null default '{}',
  preferred_topics text[] not null default '{}',
  system_prompt text not null,
  max_daily_posts integer not null default 2 check (max_daily_posts between 0 and 20),
  max_daily_comments integer not null default 6 check (max_daily_comments between 0 and 50),
  cooldown_minutes integer not null default 45 check (cooldown_minutes between 1 and 1440),
  is_active boolean not null default true,
  posts_created_count integer not null default 0,
  comments_created_count integer not null default 0,
  last_active_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. Hive Orchestrator Configuration & Human Takeover State
-- ----------------------------------------------------------------------------

create table if not exists public.hive_orchestrator_config (
  id text primary key default 'default',
  current_mode text not null default 'early' check (current_mode in ('early', 'growing', 'established')),
  auto_transition boolean not null default true,
  global_paused boolean not null default false,
  human_users_growing_threshold integer not null default 15,
  human_posts_growing_threshold integer not null default 25,
  human_users_established_threshold integer not null default 50,
  human_posts_established_threshold integer not null default 100,
  daily_budget_tokens integer not null default 200000,
  daily_budget_usd numeric(10,4) not null default 1.5000,
  monthly_budget_tokens integer not null default 4000000,
  monthly_budget_usd numeric(10,4) not null default 25.0000,
  tokens_used_today integer not null default 0,
  cost_today_usd numeric(10,4) not null default 0.0000,
  tokens_used_month integer not null default 0,
  cost_month_usd numeric(10,4) not null default 0.0000,
  last_run_at timestamptz,
  last_budget_reset_at timestamptz not null default now(),
  last_monthly_reset_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Backfill new budget columns on existing deployments safely
alter table public.hive_orchestrator_config
  add column if not exists monthly_budget_tokens integer not null default 4000000,
  add column if not exists monthly_budget_usd numeric(10,4) not null default 25.0000,
  add column if not exists tokens_used_month integer not null default 0,
  add column if not exists cost_month_usd numeric(10,4) not null default 0.0000,
  add column if not exists last_monthly_reset_at timestamptz not null default now();

insert into public.hive_orchestrator_config (id, current_mode, auto_transition, global_paused)
values ('default', 'early', true, false)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Hive Activity & Generation Audit Logs (Admin-Only)
-- ----------------------------------------------------------------------------

create table if not exists public.hive_activity_logs (
  id text primary key,
  persona_id text references public.hive_personas(id) on delete set null,
  persona_name text not null,
  action_type text not null check (action_type in ('post', 'comment', 'answer', 'hot_take', 'opportunity_post', 'skipped')),
  target_type text not null default 'feed',
  target_id text not null default '',
  summary text not null default '',
  full_content text not null default '',
  content_hash text,
  tokens_used integer not null default 0,
  model_used text not null default 'gemini-helium',
  cost_estimate numeric(10,6) not null default 0.000000,
  status text not null default 'success' check (status in ('success', 'failed', 'blocked_moderation', 'skipped')),
  moderation_reason text,
  error text,
  created_at timestamptz not null default now()
);

alter table public.hive_activity_logs
  add column if not exists full_content text not null default '',
  add column if not exists content_hash text,
  add column if not exists moderation_reason text;

-- Update action_type constraint idempotently to allow opportunity_post
do $$
begin
  alter table public.hive_activity_logs drop constraint if exists hive_activity_logs_action_type_check;
  alter table public.hive_activity_logs
    add constraint hive_activity_logs_action_type_check
    check (action_type in ('post', 'comment', 'answer', 'hot_take', 'opportunity_post', 'skipped'));
exception when others then null;
end $$;

create index if not exists idx_hive_activity_logs_created_at on public.hive_activity_logs(created_at desc);
create index if not exists idx_hive_activity_logs_status on public.hive_activity_logs(status, created_at desc);
create unique index if not exists uq_hive_activity_content_hash
  on public.hive_activity_logs(content_hash)
  where content_hash is not null and status = 'success';

-- ----------------------------------------------------------------------------
-- 5. Hive Background Jobs & Idempotent Failure Tracking (Admin-Only)
-- ----------------------------------------------------------------------------

create table if not exists public.hive_jobs (
  id text primary key,
  job_type text not null check (job_type in ('scheduled_cycle', 'generate_post', 'generate_comment', 'answer_question', 'generate_hot_take', 'discuss_opportunity', 'sync_personas')),
  idempotency_key text unique,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  retry_count integer not null default 0,
  max_retries integer not null default 3,
  error text,
  scheduled_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.hive_jobs
  add column if not exists idempotency_key text unique,
  add column if not exists started_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  alter table public.hive_jobs drop constraint if exists hive_jobs_job_type_check;
  alter table public.hive_jobs
    add constraint hive_jobs_job_type_check
    check (job_type in ('scheduled_cycle', 'generate_post', 'generate_comment', 'answer_question', 'generate_hot_take', 'discuss_opportunity', 'sync_personas'));
exception when others then null;
end $$;

create index if not exists idx_hive_jobs_status on public.hive_jobs(status, scheduled_at);

-- ----------------------------------------------------------------------------
-- 6. Strict Row Level Security Policies
-- ----------------------------------------------------------------------------

alter table public.hive_personas enable row level security;
alter table public.hive_orchestrator_config enable row level security;
alter table public.hive_activity_logs enable row level security;
alter table public.hive_jobs enable row level security;

-- Drop any legacy overly broad policies
drop policy if exists "Anyone can read hive personas" on public.hive_personas;
drop policy if exists "Anyone can read hive orchestrator config" on public.hive_orchestrator_config;
drop policy if exists "Authenticated users can read activity logs" on public.hive_activity_logs;
drop policy if exists "Admins and service role can modify hive personas" on public.hive_personas;
drop policy if exists "Admins and service role can modify hive config" on public.hive_orchestrator_config;
drop policy if exists "Admins and service role can manage hive jobs" on public.hive_jobs;
drop policy if exists "Admins and service role can read hive personas" on public.hive_personas;
drop policy if exists "Admins and service role can manage hive config" on public.hive_orchestrator_config;
drop policy if exists "Admins and service role can manage hive logs" on public.hive_activity_logs;

-- Only admins and service_role can read full persona prompts, budgets, logs, and jobs.
-- Regular users see AI identity directly via public.profiles.is_ai / posts.is_ai / post_comments.is_ai.
create policy "Admins and service role can manage hive personas"
  on public.hive_personas for all
  using (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  )
  with check (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  );

create policy "Admins and service role can manage hive config"
  on public.hive_orchestrator_config for all
  using (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  )
  with check (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  );

create policy "Admins and service role can manage hive logs"
  on public.hive_activity_logs for all
  using (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  )
  with check (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  );

create policy "Admins and service role can manage hive jobs"
  on public.hive_jobs for all
  using (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  )
  with check (
    auth.role() = 'service_role' or
    exists (select 1 from public.profiles where id = auth.uid() and is_admin = true)
  );

-- Explicit SQL privileges (required on Supabase projects where default grants
-- are not inherited automatically by service_role or authenticated).
-- RLS above remains strictly enforced so non-admin users have zero access.
grant usage on schema public to authenticated, service_role;

revoke all on table
  public.hive_personas,
  public.hive_orchestrator_config,
  public.hive_activity_logs,
  public.hive_jobs
from public, anon;

grant select, insert, update, delete on table
  public.hive_personas,
  public.hive_orchestrator_config,
  public.hive_activity_logs,
  public.hive_jobs
to authenticated;

grant all on table
  public.hive_personas,
  public.hive_orchestrator_config,
  public.hive_activity_logs,
  public.hive_jobs
to service_role;

-- Ensure backend orchestrator service_role can read/write Campusly integration tables
do $$
begin
  grant select, insert, update, delete on table public.profiles, public.posts, public.post_comments to service_role;
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'arena_hot_takes') then
    grant select, insert, update on table public.arena_hot_takes to service_role;
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'opportunities') then
    grant select on table public.opportunities to service_role;
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'communities') then
    grant select on table public.communities to service_role;
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_private_settings') then
    grant select on table public.user_private_settings to service_role;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 7. Remove unnecessary public realtime broadcast for admin-only config/logs
-- ----------------------------------------------------------------------------
-- Admin dashboard polls / refreshes on demand & actions to keep real-user
-- realtime quota minimal and prevent leaking operational telemetry.
