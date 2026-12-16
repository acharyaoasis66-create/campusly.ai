-- ============================================================================
-- Campusly — Unstop Opportunities Synchronization Migration
--
-- Non-destructive, idempotent migration extending Campusly's EXISTING
-- `public.opportunities` table with real Unstop opportunity metadata,
-- database-level duplicate prevention, expiration/unavailable tracking,
-- admin-only sync controls & run logs, concurrency locking, and automated
-- backend scheduling every 48 hours via Supabase pg_cron + pg_net.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend Existing `public.opportunities` Table (Non-Breaking)
-- ----------------------------------------------------------------------------

-- Allow system-imported opportunities (e.g. Unstop) to have NULL creator_id
-- while student-posted opportunities continue to require creator_id = auth.uid().
alter table public.opportunities
  alter column creator_id drop not null;

alter table public.opportunities
  add column if not exists source text not null default 'campusly',
  add column if not exists external_id text,
  add column if not exists source_url text,
  add column if not exists dedupe_key text,
  add column if not exists status text not null default 'open',
  add column if not exists logo_url text not null default '',
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz,
  add column if not exists deadline_at timestamptz,
  add column if not exists eligible_courses text[] not null default '{}',
  add column if not exists eligible_years text[] not null default '{}',
  add column if not exists work_mode text not null default '',
  add column if not exists reward_text text not null default '',
  add column if not exists participation_type text not null default '',
  add column if not exists skills text[] not null default '{}',
  add column if not exists last_verified_at timestamptz,
  add column if not exists consecutive_misses integer not null default 0,
  add column if not exists updated_at timestamptz not null default now();

-- Safely add CHECK constraints if they do not already exist
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'opportunities_status_check'
      and conrelid = 'public.opportunities'::regclass
  ) then
    alter table public.opportunities
      add constraint opportunities_status_check
      check (status in ('open', 'expired', 'unavailable'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'opportunities_work_mode_check'
      and conrelid = 'public.opportunities'::regclass
  ) then
    alter table public.opportunities
      add constraint opportunities_work_mode_check
      check (work_mode in ('', 'online', 'offline', 'hybrid'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'opportunities_participation_type_check'
      and conrelid = 'public.opportunities'::regclass
  ) then
    alter table public.opportunities
      add constraint opportunities_participation_type_check
      check (participation_type in ('', 'individual', 'team', 'both'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'opportunities_source_check'
      and conrelid = 'public.opportunities'::regclass
  ) then
    alter table public.opportunities
      add constraint opportunities_source_check
      check (source in ('campusly', 'unstop'));
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Database-Level Deduplication & Query Indexes
-- ----------------------------------------------------------------------------

-- Primary dedupe: stable external listing ID per source (e.g., Unstop numeric ID)
create unique index if not exists idx_opportunities_source_external_id
  on public.opportunities (source, external_id)
  where external_id is not null;

-- Secondary dedupe: canonical original listing URL per source
create unique index if not exists idx_opportunities_source_url
  on public.opportunities (source, source_url)
  where source_url is not null;

-- Fallback dedupe: normalized (source + title + organization) key
create unique index if not exists idx_opportunities_dedupe_key
  on public.opportunities (dedupe_key)
  where dedupe_key is not null;

-- Efficient filtering for Campusly's Opportunities view & expiration sweeps
create index if not exists idx_opportunities_status_category_created
  on public.opportunities (status, category, created_at desc);

create index if not exists idx_opportunities_source_status_verified
  on public.opportunities (source, status, last_verified_at asc nulls first);

create index if not exists idx_opportunities_open_deadline
  on public.opportunities (deadline_at)
  where status = 'open' and deadline_at is not null;

-- ----------------------------------------------------------------------------
-- 3. Tighten `public.opportunities` RLS (Preserve Student Flow, Protect Synced Rows)
-- ----------------------------------------------------------------------------

drop policy if exists "opportunities_insert_own" on public.opportunities;
create policy "opportunities_insert_own" on public.opportunities
  for insert to authenticated
  with check (creator_id = auth.uid() and source = 'campusly');

drop policy if exists "opportunities_delete_own" on public.opportunities;
create policy "opportunities_delete_own" on public.opportunities
  for delete to authenticated
  using (creator_id = auth.uid() and source = 'campusly');

-- ----------------------------------------------------------------------------
-- 4. Sync Configuration, Concurrency Lock & Run History Tables (Admin-Only)
-- ----------------------------------------------------------------------------

create table if not exists public.opportunity_sync_config (
  source text primary key,
  enabled boolean not null default true,
  schedule_hours integer not null default 48 check (schedule_hours between 12 and 168),
  lock_acquired_at timestamptz,
  lock_run_id uuid,
  last_successful_sync_at timestamptz,
  last_attempted_sync_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.opportunity_sync_config (source, enabled, schedule_hours)
values ('unstop', true, 48)
on conflict (source) do nothing;

create table if not exists public.opportunity_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'unstop',
  trigger_type text not null check (trigger_type in ('scheduled', 'manual')),
  triggered_by uuid references public.profiles(id) on delete set null,
  status text not null check (
    status in ('running', 'completed', 'partial', 'failed', 'skipped_disabled', 'skipped_locked')
  ),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  discovered_count integer not null default 0,
  inserted_count integer not null default 0,
  updated_count integer not null default 0,
  expired_count integer not null default 0,
  failed_count integer not null default 0,
  categories_synced text[] not null default '{}',
  error_summary text not null default '',
  error_details jsonb not null default '[]'::jsonb
);

create index if not exists idx_opportunity_sync_runs_source_started
  on public.opportunity_sync_runs (source, started_at desc);

alter table public.opportunity_sync_config enable row level security;
alter table public.opportunity_sync_runs enable row level security;

-- Reuse Campusly's existing admin authorization (`public.is_quest_admin()` -> `profiles.is_admin = true`)
drop policy if exists "opportunity_sync_config_select_admin" on public.opportunity_sync_config;
create policy "opportunity_sync_config_select_admin" on public.opportunity_sync_config
  for select to authenticated
  using (public.is_quest_admin());

drop policy if exists "opportunity_sync_config_update_admin" on public.opportunity_sync_config;
create policy "opportunity_sync_config_update_admin" on public.opportunity_sync_config
  for update to authenticated
  using (public.is_quest_admin())
  with check (public.is_quest_admin());

drop policy if exists "opportunity_sync_runs_select_admin" on public.opportunity_sync_runs;
create policy "opportunity_sync_runs_select_admin" on public.opportunity_sync_runs
  for select to authenticated
  using (public.is_quest_admin());

grant select, update on public.opportunity_sync_config to authenticated;
grant select on public.opportunity_sync_runs to authenticated;
grant all on public.opportunity_sync_config to service_role;
grant all on public.opportunity_sync_runs to service_role;

-- ----------------------------------------------------------------------------
-- 5. Atomic Concurrency Lock & Safe Deadline Expiration Functions
-- ----------------------------------------------------------------------------

-- Acquires an exclusive sync lock per source, automatically recovering locks older than p_stale_minutes.
create or replace function public.acquire_opportunity_sync_lock(
  p_source text,
  p_run_id uuid,
  p_stale_minutes integer default 20
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_locked boolean := false;
begin
  update public.opportunity_sync_config
  set
    lock_acquired_at = now(),
    lock_run_id = p_run_id,
    last_attempted_sync_at = now(),
    updated_at = now()
  where source = p_source
    and (
      lock_acquired_at is null
      or lock_acquired_at < now() - make_interval(mins => greatest(5, p_stale_minutes))
    )
  returning true into v_locked;

  return coalesce(v_locked, false);
end;
$$;

create or replace function public.release_opportunity_sync_lock(
  p_source text,
  p_run_id uuid,
  p_mark_success boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.opportunity_sync_config
  set
    lock_acquired_at = case when lock_run_id = p_run_id then null else lock_acquired_at end,
    lock_run_id = case when lock_run_id = p_run_id then null else lock_run_id end,
    last_successful_sync_at = case when p_mark_success then now() else last_successful_sync_at end,
    updated_at = now()
  where source = p_source;
end;
$$;

-- Marks open Unstop opportunities whose reliable registration deadline has passed as 'expired'.
-- Preserves the row so students who saved or applied in My Tracker retain their history.
create or replace function public.expire_past_deadline_opportunities()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  update public.opportunities
  set
    status = 'expired',
    updated_at = now()
  where source = 'unstop'
    and status = 'open'
    and deadline_at is not null
    and deadline_at < now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Restrict lock/expiration RPC execution strictly to service_role / database owner
revoke all on function public.acquire_opportunity_sync_lock(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.release_opportunity_sync_lock(text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.expire_past_deadline_opportunities() from public, anon, authenticated;
grant execute on function public.acquire_opportunity_sync_lock(text, uuid, integer) to service_role;
grant execute on function public.release_opportunity_sync_lock(text, uuid, boolean) to service_role;
grant execute on function public.expire_past_deadline_opportunities() to service_role;

-- ----------------------------------------------------------------------------
-- 6. Automatic Backend Scheduler (Every 48 Hours via Supabase pg_cron + pg_net)
-- ----------------------------------------------------------------------------
-- Uses Supabase Vault secrets (never hardcoded in SQL):
--   - `campusly_project_url`        e.g. 'https://<project-ref>.supabase.co'
--   - `campusly_unstop_cron_secret` matching Edge Function secret `UNSTOP_SYNC_CRON_SECRET`
--
-- To configure Vault secrets once in Supabase SQL Editor:
--   select vault.create_secret('https://<project-ref>.supabase.co', 'campusly_project_url');
--   select vault.create_secret('<strong-random-secret>', 'campusly_unstop_cron_secret');

create or replace function public.invoke_unstop_sync_cron()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean := false;
  v_project_url text;
  v_cron_secret text;
begin
  -- Always expire past-deadline imported listings locally, even if remote sync is paused
  perform public.expire_past_deadline_opportunities();

  select enabled into v_enabled
  from public.opportunity_sync_config
  where source = 'unstop';

  if coalesce(v_enabled, false) = false then
    insert into public.opportunity_sync_runs (
      source, trigger_type, status, completed_at, error_summary
    )
    values (
      'unstop', 'scheduled', 'skipped_disabled', now(),
      'Automatic Unstop synchronization is currently paused by admin settings.'
    );
    return;
  end if;

  -- Check whether pg_net and vault schemas are available on this Supabase instance
  if to_regnamespace('vault') is null or to_regnamespace('net') is null then
    raise notice '[Campusly] Skipping scheduled Unstop HTTP trigger: pg_net or vault extension is not enabled.';
    return;
  end if;

  execute $q$
    select decrypted_secret
    from vault.decrypted_secrets
    where name = 'campusly_project_url'
    limit 1
  $q$ into v_project_url;

  execute $q$
    select decrypted_secret
    from vault.decrypted_secrets
    where name = 'campusly_unstop_cron_secret'
    limit 1
  $q$ into v_cron_secret;

  if coalesce(trim(v_project_url), '') = '' or coalesce(trim(v_cron_secret), '') = '' then
    insert into public.opportunity_sync_runs (
      source, trigger_type, status, completed_at, error_summary
    )
    values (
      'unstop', 'scheduled', 'failed', now(),
      'Vault secrets campusly_project_url and/or campusly_unstop_cron_secret are not configured.'
    );
    return;
  end if;

  execute $q$
    select net.http_post(
      url := $1,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', $2
      ),
      body := jsonb_build_object('triggerType', 'scheduled'),
      timeout_milliseconds := 55000
    )
  $q$
  using rtrim(trim(v_project_url), '/') || '/functions/v1/sync-unstop-opportunities', trim(v_cron_secret);
end;
$$;

revoke all on function public.invoke_unstop_sync_cron() from public, anon, authenticated;
grant execute on function public.invoke_unstop_sync_cron() to service_role;

-- Register the 48-hour pg_cron schedule safely if pg_cron is enabled on the project
do $$
begin
  begin
    create extension if not exists pg_cron with schema extensions;
  exception when others then
    raise notice '[Campusly] pg_cron extension could not be auto-enabled: %', sqlerrm;
  end;

  begin
    create extension if not exists pg_net with schema extensions;
  exception when others then
    raise notice '[Campusly] pg_net extension could not be auto-enabled: %', sqlerrm;
  end;

  if to_regnamespace('cron') is not null then
    -- Remove any previous schedule with the same name for idempotency
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'campusly-unstop-sync-48h';

    -- Every 2 days (48 hours) at 03:00 UTC
    perform cron.schedule(
      'campusly-unstop-sync-48h',
      '0 3 */2 * *',
      'select public.invoke_unstop_sync_cron();'
    );
  else
    raise notice '[Campusly] cron schema not present. Enable pg_cron in Supabase Dashboard -> Database -> Extensions, then re-run the cron.schedule block.';
  end if;
end $$;

notify pgrst, 'reload schema';
