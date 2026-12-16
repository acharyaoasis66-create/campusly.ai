# Campusly — Unstop Opportunities Automatic Sync Setup

Campusly automatically populates its existing **Opportunities** section with publicly listed opportunities from [Unstop](https://unstop.com/) every **48 hours** (2 days) using a Supabase Edge Function (`sync-unstop-opportunities`) triggered by Supabase `pg_cron` + `pg_net`.

## 1. Run the Database Migration

Run `supabase/migrations/20261216_unstop_opportunities_sync.sql` in your Supabase SQL Editor (or via `supabase db push`).

Make sure the `pg_cron` and `pg_net` extensions are enabled in **Supabase Dashboard → Database → Extensions**.

## 2. Deploy the Edge Function & Set Secrets

```bash
# Generate a strong random secret for scheduled cron invocations
supabase secrets set UNSTOP_SYNC_CRON_SECRET="replace-with-a-strong-random-secret"

# Optional: add any custom Campusly production domain to CORS allowlist
# supabase secrets set ALLOWED_ORIGINS="https://your-custom-domain.com"

# Deploy the Edge Function (authentication is enforced inside the function)
supabase functions deploy sync-unstop-opportunities --no-verify-jwt
```

## 3. Configure Supabase Vault Secrets for the 48-Hour Scheduler

In **Supabase SQL Editor**, store your project URL and the same `UNSTOP_SYNC_CRON_SECRET` in Supabase Vault so `pg_cron` can invoke the Edge Function securely without hardcoding credentials:

```sql
select vault.create_secret('https://<your-project-ref>.supabase.co', 'campusly_project_url');
select vault.create_secret('replace-with-a-strong-random-secret', 'campusly_unstop_cron_secret');
```

Verify the scheduled job exists:

```sql
select jobid, jobname, schedule, command, active
from cron.job
where jobname = 'campusly-unstop-sync-48h';
```

## 4. Trigger & Inspect Synchronization Manually

1. Sign in to Campusly with an admin account (`profiles.is_admin = true`).
2. Open the **Opportunities** tab.
3. Expand the **Unstop Sync Admin** panel at the top of the Opportunities page.
4. Click **Sync Unstop Now** to run an immediate sync, toggle **Auto-Sync (48h)** on or off, or inspect the last successful sync time, discovered/added/updated/expired/failed counts, and recent run error logs.
