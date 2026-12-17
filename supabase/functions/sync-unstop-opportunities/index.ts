// ============================================================================
// Campusly — Supabase Edge Function: sync-unstop-opportunities
//
// Populates and synchronizes Campusly's EXISTING `public.opportunities` table
// with real publicly listed opportunities from Unstop (https://unstop.com/).
//
// Supported invocations:
//   1. CORS preflight `OPTIONS` — HTTP 204.
//   2. Scheduled backend cron (`pg_cron` -> `pg_net`) — authenticated strictly
//      via constant-time `x-cron-secret` matched against `UNSTOP_SYNC_CRON_SECRET`.
//   3. Manual admin trigger from Campusly's Opportunities view — authenticated
//      strictly via Supabase user Bearer JWT AND verified `profiles.is_admin = true`.
//
// Required Edge Function Secrets:
//   - SUPABASE_URL              (injected automatically by Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (injected automatically by Supabase)
//   - UNSTOP_SYNC_CRON_SECRET   (required for scheduled pg_cron invocations)
//   - ALLOWED_ORIGINS           (optional comma-separated custom Campusly domains)
// ============================================================================

// @ts-expect-error Deno runtime imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  collectPublicUnstopOpportunities,
  hasOpportunityChanged,
  toOpportunityDbRow,
  verifyUnstopListingStatus,
  type CollectionError,
} from './unstopParser.ts';

const REQUIRED_ALLOW_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-cron-secret';
const SAFE_EXTRA_CLIENT_HEADERS = new Set(['x-region', 'x-supabase-api-version']);
const MAX_STALE_REVERIFY_PER_RUN = 12;
const REVERIFY_AGE_MS = 36 * 60 * 60 * 1000; // 36 hours

function getEnv(name: string): string {
  // @ts-expect-error Deno env
  const raw = Deno.env.get(name) || '';
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

function isAllowedOrigin(origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const configured = getEnv('ALLOWED_ORIGINS')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (configured.includes(origin.replace(/\/+$/, ''))) {
    return true;
  }

  if (host === 'localhost' || host === '127.0.0.1') {
    return true;
  }

  if (parsed.protocol === 'https:') {
    if (
      host === 'campusly.app' ||
      host.endsWith('.campusly.app') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.run.app')
    ) {
      return true;
    }
  }

  return false;
}

function buildAllowHeaders(req: Request): string {
  const requested = (req.headers.get('access-control-request-headers') || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter((h) => SAFE_EXTRA_CLIENT_HEADERS.has(h));
  if (requested.length === 0) return REQUIRED_ALLOW_HEADERS;
  return `${REQUIRED_ALLOW_HEADERS}, ${Array.from(new Set(requested)).join(', ')}`;
}

function getCorsHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': buildAllowHeaders(req),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };

  const origin = (req.headers.get('origin') || '').trim();
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }

  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  });
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

// @ts-expect-error Deno.serve
Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
  }

  const supabaseUrl = getEnv('SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Supabase backend environment variables are not configured.' },
      500,
      corsHeaders,
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // --------------------------------------------------------------------------
  // 1. Authenticate Caller (Cron Secret OR Verified Campusly Admin JWT)
  // --------------------------------------------------------------------------
  let triggerType: 'scheduled' | 'manual' = 'manual';
  let triggeredBy: string | null = null;

  const incomingCronSecret = (req.headers.get('x-cron-secret') || '').trim();
  const expectedCronSecret = getEnv('UNSTOP_SYNC_CRON_SECRET');

  if (incomingCronSecret) {
    if (!expectedCronSecret || !timingSafeEqualStrings(incomingCronSecret, expectedCronSecret)) {
      return jsonResponse({ error: 'Invalid cron secret.' }, 401, corsHeaders);
    }
    triggerType = 'scheduled';
  } else {
    const authHeader = (req.headers.get('authorization') || '').trim();
    const match = /^Bearer\s+(.+)$/i.exec(authHeader);
    const jwt = match?.[1]?.trim() || '';
    if (!jwt) {
      return jsonResponse({ error: 'Authentication required.' }, 401, corsHeaders);
    }

    const { data: userData, error: authErr } = await adminClient.auth.getUser(jwt);
    if (authErr || !userData?.user?.id) {
      return jsonResponse({ error: 'Invalid or expired session.' }, 401, corsHeaders);
    }

    const { data: profileRow, error: profileErr } = await adminClient
      .from('profiles')
      .select('id, is_admin')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profileErr || !profileRow?.is_admin) {
      return jsonResponse(
        { error: 'Admin privileges are required to trigger Unstop synchronization.' },
        403,
        corsHeaders,
      );
    }

    triggerType = 'manual';
    triggeredBy = profileRow.id;
  }

  // --------------------------------------------------------------------------
  // 2. Check Sync Enabled State (for scheduled runs) & Acquire Concurrency Lock
  // --------------------------------------------------------------------------
  const { data: configRow } = await adminClient
    .from('opportunity_sync_config')
    .select('enabled, schedule_hours')
    .eq('source', 'unstop')
    .maybeSingle();

  if (triggerType === 'scheduled' && configRow && configRow.enabled === false) {
    await adminClient.from('opportunity_sync_runs').insert({
      source: 'unstop',
      trigger_type: 'scheduled',
      triggered_by: null,
      status: 'skipped_disabled',
      completed_at: new Date().toISOString(),
      error_summary: 'Automatic Unstop synchronization is disabled in admin settings.',
    });
    return jsonResponse(
      { ok: true, status: 'skipped_disabled', message: 'Automatic sync is paused.' },
      200,
      corsHeaders,
    );
  }

  const runId = crypto.randomUUID();
  const { data: lockAcquired, error: lockErr } = await adminClient.rpc(
    'acquire_opportunity_sync_lock',
    {
      p_source: 'unstop',
      p_run_id: runId,
      p_stale_minutes: 20,
    },
  );

  if (lockErr) {
    return jsonResponse(
      { error: `Unable to acquire sync lock: ${lockErr.message}` },
      500,
      corsHeaders,
    );
  }

  if (!lockAcquired) {
    await adminClient.from('opportunity_sync_runs').insert({
      source: 'unstop',
      trigger_type: triggerType,
      triggered_by: triggeredBy,
      status: 'skipped_locked',
      completed_at: new Date().toISOString(),
      error_summary: 'Another Unstop synchronization is already running.',
    });
    return jsonResponse(
      { ok: false, status: 'skipped_locked', error: 'A synchronization is already in progress.' },
      409,
      corsHeaders,
    );
  }

  // Record running job immediately so admins can monitor progress
  await adminClient.from('opportunity_sync_runs').insert({
    id: runId,
    source: 'unstop',
    trigger_type: triggerType,
    triggered_by: triggeredBy,
    status: 'running',
    started_at: new Date().toISOString(),
  });

  let markSuccess = false;
  let discoveredCount = 0;
  let insertedCount = 0;
  let updatedCount = 0;
  let expiredCount = 0;
  let failedCount = 0;
  let categoriesSynced: string[] = [];
  const errors: CollectionError[] = [];

  try {
    // Step A: Expire any open Unstop listings whose deadline_at has already passed
    const { data: expiredByDeadline } = await adminClient.rpc('expire_past_deadline_opportunities');
    if (typeof expiredByDeadline === 'number' && expiredByDeadline > 0) {
      expiredCount += expiredByDeadline;
    }

    // Step B: Collect live public listings from Unstop across all mapped categories
    const collection = await collectPublicUnstopOpportunities();
    discoveredCount = collection.discoveredCount;
    failedCount = collection.failedCount;
    categoriesSynced = collection.categoriesSynced;
    errors.push(...collection.errors);

    // Step C: Load existing Unstop rows once for fast, deterministic deduplication & diffing
    const { data: existingRows, error: fetchExistingErr } = await adminClient
      .from('opportunities')
      .select(
        'id, external_id, source_url, dedupe_key, title, organization, category, description, eligibility, eligible_courses, eligible_years, deadline, deadline_at, starts_at, ends_at, apply_url, logo_url, location, work_mode, is_remote, reward_text, participation_type, skills, status, last_verified_at',
      )
      .eq('source', 'unstop');

    if (fetchExistingErr) {
      throw new Error(`Failed to read existing opportunities: ${fetchExistingErr.message}`);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byExternalId = new Map<string, Record<string, any>>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bySourceUrl = new Map<string, Record<string, any>>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byDedupeKey = new Map<string, Record<string, any>>();

    for (const row of existingRows || []) {
      if (row.external_id) byExternalId.set(String(row.external_id), row);
      if (row.source_url) bySourceUrl.set(String(row.source_url), row);
      if (row.dedupe_key) byDedupeKey.set(String(row.dedupe_key), row);
    }

    const seenRowIds = new Set<string>();
    const verifiedOnlyIds: string[] = [];
    const nowIso = new Date().toISOString();

    // Step D: Idempotent insert/update of collected listings
    for (const item of collection.items) {
      const existing =
        byExternalId.get(item.externalId) ||
        bySourceUrl.get(item.sourceUrl) ||
        byDedupeKey.get(item.dedupeKey);

      if (!existing) {
        const payload = toOpportunityDbRow(item);
        const { error: insertErr } = await adminClient.from('opportunities').insert(payload);
        if (insertErr) {
          // Handle rare race/constraint conflict safely without crashing the sync
          failedCount += 1;
          errors.push({
            scope: 'db_insert',
            itemId: item.externalId,
            message: insertErr.message,
          });
        } else {
          insertedCount += 1;
          seenRowIds.add(payload.id);
          byExternalId.set(item.externalId, payload);
          bySourceUrl.set(item.sourceUrl, payload);
          byDedupeKey.set(item.dedupeKey, payload);
        }
      } else {
        seenRowIds.add(existing.id);
        if (hasOpportunityChanged(existing, item)) {
          const { id: _ignoredId, ...updatePayload } = toOpportunityDbRow(item);
          const { error: updateErr } = await adminClient
            .from('opportunities')
            .update(updatePayload)
            .eq('id', existing.id);
          if (updateErr) {
            failedCount += 1;
            errors.push({
              scope: 'db_update',
              itemId: item.externalId,
              message: updateErr.message,
            });
          } else {
            updatedCount += 1;
          }
        } else {
          verifiedOnlyIds.push(existing.id);
        }
      }
    }

    // Batch-update last_verified_at for unchanged seen listings in one query
    if (verifiedOnlyIds.length > 0) {
      await adminClient
        .from('opportunities')
        .update({ last_verified_at: nowIso, consecutive_misses: 0 })
        .in('id', verifiedOnlyIds);
    }

    // Step E: Re-verify a bounded batch of older unseen open Unstop listings directly
    // so closed/removed listings transition cleanly without falsely expiring live ones
    const nowMs = Date.now();
    const staleOpenRows = (existingRows || [])
      .filter((row) => {
        if (row.status !== 'open' || seenRowIds.has(row.id) || !row.external_id) return false;
        const lastVerMs = row.last_verified_at ? Date.parse(row.last_verified_at) : 0;
        return !lastVerMs || nowMs - lastVerMs >= REVERIFY_AGE_MS;
      })
      .slice(0, MAX_STALE_REVERIFY_PER_RUN);

    for (const staleRow of staleOpenRows) {
      const check = await verifyUnstopListingStatus(String(staleRow.external_id), nowIso);
      if (check.outcome === 'expired' || check.outcome === 'unavailable') {
        const { error: expErr } = await adminClient
          .from('opportunities')
          .update({
            status: check.outcome,
            deadline: check.deadline ?? staleRow.deadline,
            deadline_at: check.deadlineAt ?? staleRow.deadline_at,
            last_verified_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', staleRow.id);
        if (!expErr) {
          expiredCount += 1;
        }
      } else if (check.outcome === 'open') {
        await adminClient
          .from('opportunities')
          .update({
            last_verified_at: nowIso,
            consecutive_misses: 0,
          })
          .eq('id', staleRow.id);
      } else if (check.reason) {
        errors.push({
          scope: 'reverify',
          itemId: String(staleRow.external_id),
          message: check.reason,
        });
      }
    }

    const finalStatus =
      collection.items.length === 0 && errors.length > 0
        ? 'failed'
        : errors.length > 0
          ? 'partial'
          : 'completed';
    markSuccess = finalStatus === 'completed' || finalStatus === 'partial';

    const errorSummary =
      errors.length === 0
        ? ''
        : errors
            .slice(0, 3)
            .map((e) => `[${e.scope}] ${e.message}`)
            .join(' | ')
            .slice(0, 500);

    await adminClient
      .from('opportunity_sync_runs')
      .update({
        status: finalStatus,
        completed_at: new Date().toISOString(),
        discovered_count: discoveredCount,
        inserted_count: insertedCount,
        updated_count: updatedCount,
        expired_count: expiredCount,
        failed_count: failedCount,
        categories_synced: categoriesSynced,
        error_summary: errorSummary,
        error_details: errors.slice(0, 25),
      })
      .eq('id', runId);

    return jsonResponse(
      {
        ok: markSuccess,
        runId,
        status: finalStatus,
        discoveredCount,
        insertedCount,
        updatedCount,
        expiredCount,
        failedCount,
        categoriesSynced,
        errorSummary,
      },
      200,
      corsHeaders,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected sync failure.';
    errors.push({ scope: 'fatal', message: msg });
    await adminClient
      .from('opportunity_sync_runs')
      .update({
        status: 'failed',
        completed_at: new Date().toISOString(),
        discovered_count: discoveredCount,
        inserted_count: insertedCount,
        updated_count: updatedCount,
        expired_count: expiredCount,
        failed_count: failedCount + 1,
        categories_synced: categoriesSynced,
        error_summary: msg.slice(0, 500),
        error_details: errors.slice(0, 25),
      })
      .eq('id', runId);

    return jsonResponse({ ok: false, runId, status: 'failed', error: msg }, 500, corsHeaders);
  } finally {
    await adminClient.rpc('release_opportunity_sync_lock', {
      p_source: 'unstop',
      p_run_id: runId,
      p_mark_success: markSuccess,
    });
  }
});
