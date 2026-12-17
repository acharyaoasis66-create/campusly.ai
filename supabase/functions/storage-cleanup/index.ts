// ============================================================================
// Campusly — Supabase Edge Function: storage-cleanup
//
// Guarantees permanent removal of unreferenced media files from the
// `campusly-media` Supabase Storage bucket whenever content is deleted, replaced,
// discarded, expired, or an account is deleted.
//
// Supported actions (POST JSON):
//   1. `process_paths` (Authenticated User JWT):
//        Immediately verifies reference count = 0 and deletes user-owned (or
//        already queued-for-user) paths from `campusly-media`.
//   2. `delete_account_and_media` (Authenticated User JWT):
//        Atomically deletes the caller's account via `prepare_and_delete_own_account`
//        and immediately purges all queued + user-folder Storage objects.
//   3. `process_queue` (Cron `x-cron-secret` OR Admin JWT):
//        Optionally purges expired ephemeral stories/notes and processes due
//        `storage_deletion_queue` rows with retryable exponential backoff.
//   4. `audit_orphans` (Admin JWT, read-only dry-run):
//        Recursively inspects `campusly-media` and reports objects not
//        referenced by any active database row.
//   5. `purge_orphans` (Admin JWT, requires `{ dryRun: false }`):
//        Re-verifies each unreferenced object and permanently removes orphans.
//
// Required Edge Function Secrets:
//   - SUPABASE_URL                  (injected automatically by Supabase)
//   - SUPABASE_ANON_KEY             (optional; falls back to service role w/ auth header)
//   - SUPABASE_SERVICE_ROLE_KEY     (injected automatically by Supabase)
//   - STORAGE_CLEANUP_CRON_SECRET   (for hourly pg_cron queue/expiration sweeps)
//   - ALLOWED_ORIGINS               (optional comma-separated custom Campusly domains)
// ============================================================================

// @ts-expect-error Deno runtime imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const MEDIA_BUCKET = 'campusly-media';
const REQUIRED_ALLOW_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-cron-secret';
const SAFE_EXTRA_CLIENT_HEADERS = new Set(['x-region', 'x-supabase-api-version']);
const MAX_PATHS_PER_CALL = 100;
const STORAGE_REMOVE_CHUNK = 50;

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
  if (ab.length !== bb.length || ab.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function normalizeCandidatePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value || value.length > 512) return null;

  value = value.split('?')[0].split('#')[0];

  if (/^https?:\/\//i.test(value)) {
    const markers = [
      `/storage/v1/object/public/${MEDIA_BUCKET}/`,
      `/storage/v1/object/sign/${MEDIA_BUCKET}/`,
      `/storage/v1/object/authenticated/${MEDIA_BUCKET}/`,
      `/storage/v1/object/${MEDIA_BUCKET}/`,
    ];
    let extracted: string | null = null;
    const lower = value.toLowerCase();
    for (const marker of markers) {
      const idx = lower.indexOf(marker);
      if (idx >= 0) {
        extracted = value.slice(idx + marker.length);
        break;
      }
    }
    if (!extracted) return null;
    value = extracted;
  } else if (value.startsWith(`${MEDIA_BUCKET}/`)) {
    value = value.slice(`${MEDIA_BUCKET}/`.length);
  }

  try {
    value = decodeURIComponent(value);
  } catch {
    value = value.replace(/%2F/gi, '/').replace(/%20/g, ' ');
  }

  value = value.replace(/^\/+/, '');
  if (
    !value ||
    value.includes('..') ||
    value.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(value) ||
    !value.includes('/')
  ) {
    return null;
  }

  return value;
}

async function isReferencedInDb(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  objectPath: string,
): Promise<boolean> {
  const { data, error } = await adminClient.rpc('is_storage_object_referenced', {
    p_bucket_id: MEDIA_BUCKET,
    p_object_path: objectPath,
  });

  if (error) {
    // Fail-safe: never delete an object if reference verification errors out
    throw new Error(`Reference check failed: ${error.message}`);
  }
  return Boolean(data);
}

async function removeStoragePathsInChunks(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  paths: string[],
): Promise<{ deleted: string[]; failed: Array<{ path: string; error: string }> }> {
  const deleted: string[] = [];
  const failed: Array<{ path: string; error: string }> = [];

  for (let i = 0; i < paths.length; i += STORAGE_REMOVE_CHUNK) {
    const chunk = paths.slice(i, i + STORAGE_REMOVE_CHUNK);
    const { error } = await adminClient.storage.from(MEDIA_BUCKET).remove(chunk);
    if (error) {
      for (const p of chunk) {
        failed.push({ path: p, error: error.message || 'Storage remove failed' });
      }
    } else {
      deleted.push(...chunk);
    }
  }

  return { deleted, failed };
}

async function listAllBucketObjectPaths(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  rootPrefix = '',
): Promise<string[]> {
  const files: string[] = [];
  const dirQueue: string[] = [rootPrefix.replace(/^\/+|\/+$/g, '')];
  const visitedDirs = new Set<string>();

  while (dirQueue.length > 0) {
    const currentDir = dirQueue.shift() ?? '';
    if (visitedDirs.has(currentDir)) continue;
    visitedDirs.add(currentDir);

    let offset = 0;
    const pageSize = 1000;

    while (true) {
      const { data, error } = await adminClient.storage
        .from(MEDIA_BUCKET)
        .list(currentDir, {
          limit: pageSize,
          offset,
          sortBy: { column: 'name', order: 'asc' },
        });

      if (error) {
        throw new Error(`Unable to list storage prefix "${currentDir}": ${error.message}`);
      }

      const entries = (data || []) as Array<{
        name: string;
        id: string | null;
      }>;

      for (const entry of entries) {
        if (!entry.name || entry.name === '.emptyFolderPlaceholder') continue;
        const fullPath = currentDir ? `${currentDir}/${entry.name}` : entry.name;
        if (entry.id === null) {
          dirQueue.push(fullPath);
        } else {
          files.push(fullPath);
        }
      }

      if (entries.length < pageSize) break;
      offset += pageSize;
    }
  }

  return files;
}

// @ts-expect-error Deno global
Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const supabaseUrl = getEnv('SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = getEnv('SUPABASE_ANON_KEY') || serviceRoleKey;

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.' },
      500,
      corsHeaders,
    );
  }

  let body: Record<string, unknown> = {};
  try {
    const raw = await req.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as Record<string, unknown>;
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
  }

  const action = String(body.action || 'process_paths').trim();
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Authenticate caller (either x-cron-secret OR Bearer user JWT)
  const cronSecret = getEnv('STORAGE_CLEANUP_CRON_SECRET');
  const incomingCronHeader = (req.headers.get('x-cron-secret') || '').trim();
  const isCronAuthorized = Boolean(
    cronSecret && incomingCronHeader && timingSafeEqualStrings(cronSecret, incomingCronHeader),
  );

  let callerUserId: string | null = null;
  let callerJwt: string | null = null;
  let isAdmin = false;

  if (!isCronAuthorized) {
    const authHeader = req.headers.get('authorization') || '';
    const jwt = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!jwt) {
      return jsonResponse({ error: 'Missing Authorization header.' }, 401, corsHeaders);
    }

    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Invalid or expired user session.' }, 401, corsHeaders);
    }

    callerUserId = userData.user.id;
    callerJwt = jwt;

    const { data: prof } = await adminClient
      .from('profiles')
      .select('is_admin')
      .eq('id', callerUserId)
      .maybeSingle();

    isAdmin = Boolean(prof?.is_admin);
  }

  try {
    // ------------------------------------------------------------------------
    // ACTION 1: `process_paths` — Immediate deletion of unreferenced paths
    // ------------------------------------------------------------------------
    if (action === 'process_paths') {
      if (!callerUserId) {
        return jsonResponse({ error: 'User authentication required.' }, 401, corsHeaders);
      }

      const rawPaths = Array.isArray(body.paths) ? body.paths : [];
      const candidatePaths = Array.from(
        new Set(
          rawPaths
            .map(normalizeCandidatePath)
            .filter((p): p is string => Boolean(p)),
        ),
      ).slice(0, MAX_PATHS_PER_CALL);

      if (candidatePaths.length === 0) {
        return jsonResponse(
          { ok: true, deleted: [], skippedReferenced: [], failed: [] },
          200,
          corsHeaders,
        );
      }

      // Authorize each path: owned by caller prefix, queued with caller owner_id, or admin
      let authorizedSet: Set<string>;
      if (isAdmin) {
        authorizedSet = new Set(candidatePaths);
      } else {
        const prefix = `${callerUserId}/`;
        const ownedByPrefix = candidatePaths.filter((p) => p.startsWith(prefix));
        const needQueueCheck = candidatePaths.filter((p) => !p.startsWith(prefix));

        authorizedSet = new Set(ownedByPrefix);
        if (needQueueCheck.length > 0) {
          const { data: queueOwners } = await adminClient
            .from('storage_deletion_queue')
            .select('object_path')
            .eq('bucket_id', MEDIA_BUCKET)
            .eq('owner_id', callerUserId)
            .in('object_path', needQueueCheck);

          for (const row of queueOwners || []) {
            if (row.object_path) authorizedSet.add(String(row.object_path));
          }
        }
      }

      const authorizedPaths = candidatePaths.filter((p) => authorizedSet.has(p));
      const unauthorizedPaths = candidatePaths.filter((p) => !authorizedSet.has(p));

      const toDelete: string[] = [];
      const skippedReferenced: string[] = [];
      const failed: Array<{ path: string; error: string }> = unauthorizedPaths.map((p) => ({
        path: p,
        error: 'Not authorized to delete this object',
      }));

      for (const path of authorizedPaths) {
        try {
          const stillReferenced = await isReferencedInDb(adminClient, path);
          if (stillReferenced) {
            skippedReferenced.push(path);
          } else {
            toDelete.push(path);
          }
        } catch (err) {
          failed.push({
            path,
            error: err instanceof Error ? err.message : 'Reference check failed',
          });
        }
      }

      const removeResult =
        toDelete.length > 0
          ? await removeStoragePathsInChunks(adminClient, toDelete)
          : { deleted: [], failed: [] };

      failed.push(...removeResult.failed);

      // Keep storage_deletion_queue state synchronized with immediate outcomes
      const nowIso = new Date().toISOString();
      if (removeResult.deleted.length > 0) {
        await adminClient
          .from('storage_deletion_queue')
          .update({
            status: 'deleted',
            deleted_at: nowIso,
            last_error: '',
            updated_at: nowIso,
          })
          .eq('bucket_id', MEDIA_BUCKET)
          .in('object_path', removeResult.deleted);
      }

      if (skippedReferenced.length > 0) {
        await adminClient
          .from('storage_deletion_queue')
          .update({
            status: 'skipped_referenced',
            last_error: 'Object still referenced by an active database record.',
            updated_at: nowIso,
          })
          .eq('bucket_id', MEDIA_BUCKET)
          .in('object_path', skippedReferenced);
      }

      for (const f of removeResult.failed) {
        await adminClient
          .from('storage_deletion_queue')
          .update({
            status: 'pending',
            last_error: f.error.slice(0, 500),
            updated_at: nowIso,
          })
          .eq('bucket_id', MEDIA_BUCKET)
          .eq('object_path', f.path);
      }

      return jsonResponse(
        {
          ok: true,
          deleted: removeResult.deleted,
          skippedReferenced,
          failed,
        },
        200,
        corsHeaders,
      );
    }

    // ------------------------------------------------------------------------
    // ACTION 2: `delete_account_and_media` — Atomic account + storage wipe
    // ------------------------------------------------------------------------
    if (action === 'delete_account_and_media') {
      if (!callerUserId || !callerJwt) {
        return jsonResponse({ error: 'User authentication required.' }, 401, corsHeaders);
      }

      // Invoke prepare_and_delete_own_account under the caller's live JWT so
      // auth.uid() matches callerUserId before auth.users row is deleted.
      const userClient = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${callerJwt}` } },
      });

      const { data: rpcRes, error: rpcErr } = await userClient.rpc(
        'prepare_and_delete_own_account',
      );
      if (rpcErr) {
        return jsonResponse(
          { error: rpcErr.message || 'Unable to delete account.' },
          400,
          corsHeaders,
        );
      }

      const queuedFromRpc = Array.isArray((rpcRes as { queuedPaths?: unknown[] })?.queuedPaths)
        ? ((rpcRes as { queuedPaths: unknown[] }).queuedPaths
            .map(normalizeCandidatePath)
            .filter((p): p is string => Boolean(p)))
        : [];

      const { data: queuedRows } = await adminClient
        .from('storage_deletion_queue')
        .select('object_path')
        .eq('bucket_id', MEDIA_BUCKET)
        .eq('owner_id', callerUserId)
        .in('status', ['pending', 'failed']);

      let folderPaths: string[] = [];
      try {
        folderPaths = await listAllBucketObjectPaths(adminClient, callerUserId);
      } catch {
        folderPaths = [];
      }

      const allCandidates = Array.from(
        new Set([
          ...queuedFromRpc,
          ...(queuedRows || []).map((r: { object_path: string }) => r.object_path),
          ...folderPaths,
        ]),
      );

      const safeToDelete: string[] = [];
      const skippedReferenced: string[] = [];

      for (const path of allCandidates) {
        try {
          const ref = await isReferencedInDb(adminClient, path);
          if (ref) skippedReferenced.push(path);
          else safeToDelete.push(path);
        } catch {
          // Leave in storage_deletion_queue for retry if DB check transiently failed
        }
      }

      const removeResult =
        safeToDelete.length > 0
          ? await removeStoragePathsInChunks(adminClient, safeToDelete)
          : { deleted: [], failed: [] };

      const nowIso = new Date().toISOString();
      if (removeResult.deleted.length > 0) {
        await adminClient
          .from('storage_deletion_queue')
          .update({
            status: 'deleted',
            deleted_at: nowIso,
            last_error: '',
            updated_at: nowIso,
          })
          .eq('bucket_id', MEDIA_BUCKET)
          .in('object_path', removeResult.deleted);
      }
      if (skippedReferenced.length > 0) {
        await adminClient
          .from('storage_deletion_queue')
          .update({
            status: 'skipped_referenced',
            last_error: 'Still referenced after account cascade.',
            updated_at: nowIso,
          })
          .eq('bucket_id', MEDIA_BUCKET)
          .in('object_path', skippedReferenced);
      }

      return jsonResponse(
        {
          ok: true,
          accountDeleted: true,
          deletedCount: removeResult.deleted.length,
          skippedReferencedCount: skippedReferenced.length,
          failedCount: removeResult.failed.length,
        },
        200,
        corsHeaders,
      );
    }

    // ------------------------------------------------------------------------
    // ACTION 3: `process_queue` — Retry queued deletions + expired stories
    // ------------------------------------------------------------------------
    if (action === 'process_queue') {
      if (!isCronAuthorized && !isAdmin) {
        return jsonResponse(
          { error: 'Admin or valid cron authorization required.' },
          403,
          corsHeaders,
        );
      }

      let expiredStories = 0;
      let expiredNotes = 0;
      if (body.cleanupExpired !== false) {
        const { data: expData } = await adminClient.rpc('cleanup_expired_ephemeral_content');
        if (expData && typeof expData === 'object') {
          expiredStories = Number((expData as { deletedStories?: number }).deletedStories || 0);
          expiredNotes = Number((expData as { deletedNotes?: number }).deletedNotes || 0);
        }
      }

      const limit = Math.min(250, Math.max(1, Number(body.limit || 100)));
      const { data: claimed, error: claimErr } = await adminClient.rpc(
        'claim_storage_deletion_batch',
        { p_limit: limit },
      );

      if (claimErr) {
        return jsonResponse({ error: claimErr.message }, 500, corsHeaders);
      }

      const items = (claimed || []) as Array<{
        id: string;
        bucket_id: string;
        object_path: string;
      }>;

      const unreferencedItems: Array<{ id: string; object_path: string }> = [];
      let skippedCount = 0;
      let deletedCount = 0;
      let failedCount = 0;

      for (const item of items) {
        try {
          const referenced = await isReferencedInDb(adminClient, item.object_path);
          if (referenced) {
            await adminClient.rpc('complete_storage_deletion_item', {
              p_id: item.id,
              p_status: 'skipped_referenced',
              p_error: 'Referenced by an active database row',
            });
            skippedCount += 1;
          } else {
            unreferencedItems.push(item);
          }
        } catch (err) {
          await adminClient.rpc('complete_storage_deletion_item', {
            p_id: item.id,
            p_status: 'error',
            p_error: err instanceof Error ? err.message : 'Reference verification failed',
          });
          failedCount += 1;
        }
      }

      if (unreferencedItems.length > 0) {
        const { deleted, failed } = await removeStoragePathsInChunks(
          adminClient,
          unreferencedItems.map((i) => i.object_path),
        );
        const failedMap = new Map(failed.map((f) => [f.path, f.error]));
        const deletedSet = new Set(deleted);

        for (const item of unreferencedItems) {
          if (deletedSet.has(item.object_path)) {
            await adminClient.rpc('complete_storage_deletion_item', {
              p_id: item.id,
              p_status: 'deleted',
              p_error: '',
            });
            deletedCount += 1;
          } else {
            await adminClient.rpc('complete_storage_deletion_item', {
              p_id: item.id,
              p_status: 'error',
              p_error: failedMap.get(item.object_path) || 'Storage remove error',
            });
            failedCount += 1;
          }
        }
      }

      return jsonResponse(
        {
          ok: true,
          expiredStories,
          expiredNotes,
          claimedCount: items.length,
          deletedCount,
          skippedCount,
          failedCount,
        },
        200,
        corsHeaders,
      );
    }

    // ------------------------------------------------------------------------
    // ACTION 4 & 5: `audit_orphans` & `purge_orphans` (Admin-Only)
    // ------------------------------------------------------------------------
    if (action === 'audit_orphans' || action === 'purge_orphans') {
      if (!isAdmin) {
        return jsonResponse({ error: 'Admin privileges required.' }, 403, corsHeaders);
      }

      let candidateObjects: string[];
      if (action === 'purge_orphans' && Array.isArray(body.paths) && body.paths.length > 0) {
        candidateObjects = Array.from(
          new Set(
            body.paths
              .map(normalizeCandidatePath)
              .filter((p): p is string => Boolean(p)),
          ),
        );
      } else {
        const prefix = typeof body.prefix === 'string' ? body.prefix : '';
        candidateObjects = await listAllBucketObjectPaths(adminClient, prefix);
      }

      const orphanedPaths: string[] = [];
      let referencedCount = 0;
      const folderBreakdown: Record<string, number> = {};

      const CHECK_CONCURRENCY = 10;
      for (let i = 0; i < candidateObjects.length; i += CHECK_CONCURRENCY) {
        const slice = candidateObjects.slice(i, i + CHECK_CONCURRENCY);
        const results = await Promise.all(
          slice.map(async (path) => ({
            path,
            referenced: await isReferencedInDb(adminClient, path),
          })),
        );

        for (const r of results) {
          if (r.referenced) {
            referencedCount += 1;
          } else {
            orphanedPaths.push(r.path);
            const folder = r.path.split('/')[1] || 'root';
            folderBreakdown[folder] = (folderBreakdown[folder] || 0) + 1;
          }
        }
      }

      if (action === 'audit_orphans' || body.dryRun !== false) {
        return jsonResponse(
          {
            ok: true,
            dryRun: true,
            totalObjects: candidateObjects.length,
            referencedCount,
            orphanedCount: orphanedPaths.length,
            breakdownByFolder: folderBreakdown,
            orphanedPaths: orphanedPaths.slice(0, 2000),
            truncated: orphanedPaths.length > 2000,
          },
          200,
          corsHeaders,
        );
      }

      // Controlled purge (requires explicit `{ dryRun: false }`)
      const { deleted, failed } =
        orphanedPaths.length > 0
          ? await removeStoragePathsInChunks(adminClient, orphanedPaths)
          : { deleted: [], failed: [] };

      if (deleted.length > 0) {
        const nowIso = new Date().toISOString();
        await adminClient
          .from('storage_deletion_queue')
          .update({
            status: 'deleted',
            deleted_at: nowIso,
            last_error: '',
            updated_at: nowIso,
          })
          .eq('bucket_id', MEDIA_BUCKET)
          .in('object_path', deleted);
      }

      return jsonResponse(
        {
          ok: true,
          dryRun: false,
          totalInspected: candidateObjects.length,
          referencedPreserved: referencedCount,
          deletedCount: deleted.length,
          failedCount: failed.length,
          failed,
        },
        200,
        corsHeaders,
      );
    }

    return jsonResponse({ error: `Unknown action: ${action}` }, 400, corsHeaders);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Storage cleanup failed.' },
      500,
      corsHeaders,
    );
  }
});
