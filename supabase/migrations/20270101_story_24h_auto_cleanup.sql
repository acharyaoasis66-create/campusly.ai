-- ============================================================================
-- Campusly — Guarantee Automatic 24-Hour Story & Ephemeral Cleanup
-- Run once in the Supabase SQL Editor if pg_cron was not previously enabled.
-- Safe & idempotent: can be re-run without side effects.
-- ============================================================================

-- Index makes expired-story sweeps instant even at high row volume
create index if not exists stories_expires_at_idx
  on public.stories (expires_at);

-- Enable pg_cron when permissions allow (otherwise enable it in Supabase Dashboard -> Extensions)
do $$
begin
  create extension if not exists pg_cron;
exception
  when others then
    raise notice 'pg_cron could not be enabled automatically: %', sqlerrm;
end $$;

-- Schedule automatic purge every 15 minutes (deletes stories where expires_at <= now(),
-- deletes story notifications, deletes expired notes, and triggers storage-cleanup queue
-- so story media files are also removed from the campusly-media bucket).
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'campusly-storage-cleanup-hourly';

    perform cron.schedule(
      'campusly-storage-cleanup-hourly',
      '*/15 * * * *',
      'select public.invoke_storage_cleanup_cron();'
    );
  end if;
end $$;
