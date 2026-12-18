// ============================================================================
// Campusly — Supabase Edge Function: send-push-notification
//
// Delivers genuine VAPID Web Push notifications via RFC 8291 encryption even
// when the Campusly browser tab, browser window, or installed PWA is closed.
//
// Supported invocations:
//   1. CORS preflight `OPTIONS` — handled immediately with HTTP 204 (no JWT).
//   2. Browser test POST `{ action: "test" }` — authenticated strictly with the
//      signed-in user's Supabase Bearer JWT (`Authorization: Bearer <jwt>`).
//   3. Supabase Database Webhook on `public.notifications` INSERT —
//      authenticated separately via mandatory `x-webhook-secret` header
//      matched in constant time against `WEBHOOK_SECRET`.
//
// Required Edge Function Secrets (NEVER expose secrets to frontend):
//   - VAPID_PUBLIC_KEY          (65-byte P-256 key, URL-safe Base64, no "=")
//   - VAPID_PRIVATE_KEY         (32-byte P-256 key, URL-safe Base64, no "=")
//   - VAPID_SUBJECT             (e.g. "mailto:support@campusly.app")
//   - WEBHOOK_SECRET            (mandatory shared secret for Database Webhook)
//   - SUPABASE_URL              (injected automatically by Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (injected automatically by Supabase)
//   - ALLOWED_ORIGINS           (optional comma-separated extra allowed origins)
// ============================================================================

// @ts-expect-error Deno runtime imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
// @ts-expect-error Deno npm specifier for RFC 8291 Web Push
import webpush from 'npm:web-push@3.6.7';

interface NotificationRow {
  id: string;
  recipient_id: string;
  actor_id: string;
  actor_name: string;
  actor_username: string;
  actor_avatar_url?: string;
  type: string;
  title: string;
  body: string;
  target_type: string;
  target_id: string;
}

interface PushSubRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  notify_messages: boolean;
  notify_social: boolean;
}

interface DeliveryAttempt {
  provider: string;
  statusCode: number;
  ok: boolean;
  reason?: string;
}

interface DeliverySummary {
  sent: number;
  failed: number;
  removed: number;
  subscriptionsFound: number;
  results: DeliveryAttempt[];
}

type VapidValidationResult =
  | {
      ok: true;
      publicKey: string;
      privateKey: string;
      subject: string;
    }
  | {
      ok: false;
      logMessage: string;
      clientMessage: string;
    };

const REQUIRED_ALLOW_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-webhook-secret';

const SAFE_EXTRA_CLIENT_HEADERS = new Set(['x-region', 'x-supabase-api-version']);

const URL_SAFE_BASE64_RE = /^[A-Za-z0-9\-_]+$/;

function getEnv(name: string): string {
  // @ts-expect-error Deno env
  const raw = Deno.env.get(name) || '';
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

/**
 * Normalizes standard or URL-safe Base64 VAPID keys into strict unpadded
 * URL-safe Base64 (converting '+' -> '-', '/' -> '_', stripping whitespace,
 * surrounding quotes, and trailing '=' padding).
 */
export function normalizeVapidKey(raw: string): string {
  const cleaned = raw.trim().replace(/^["']+|["']+$/g, '').replace(/\s+/g, '');
  if (!cleaned) return '';
  return cleaned.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function normalizeVapidSubject(raw: string): string {
  const cleaned = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  if (!cleaned) return 'mailto:notifications@campusly.app';
  if (/^(mailto:|https:\/\/)/i.test(cleaned)) return cleaned;
  // Auto-prepend mailto: if a plain email address was configured without scheme
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return `mailto:${cleaned}`;
  }
  return cleaned;
}

function decodeBase64UrlToBytes(input: string): Uint8Array | null {
  if (!input || !URL_SAFE_BASE64_RE.test(input)) return null;
  const standard = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (standard.length % 4)) % 4;
  if (padLen === 3) return null; // Impossible base64 length (length % 4 === 1)
  try {
    const binary = atob(standard + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Validates VAPID public key, private key, and subject before passing them to
 * webpush.setVapidDetails(). Returns actionable diagnostics without exposing
 * any key material.
 */
export function validateVapidConfig(raw: {
  publicKey: string;
  privateKey: string;
  subject: string;
}): VapidValidationResult {
  const publicKey = normalizeVapidKey(raw.publicKey);
  const privateKey = normalizeVapidKey(raw.privateKey);
  const subject = normalizeVapidSubject(raw.subject);

  if (!publicKey || !privateKey) {
    return {
      ok: false,
      logMessage: `Missing VAPID secrets (publicConfigured=${Boolean(publicKey)}, privateConfigured=${Boolean(privateKey)}).`,
      clientMessage:
        'Web Push server secrets (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY) are not configured.',
    };
  }

  if (!/^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s]+)$/i.test(subject)) {
    return {
      ok: false,
      logMessage:
        'Invalid VAPID_SUBJECT format. Expected "mailto:you@example.com" or an "https://" URL.',
      clientMessage:
        'Server VAPID_SUBJECT is invalid. Set it to "mailto:your-email@example.com" or an https:// URL.',
    };
  }

  if (
    /BEGIN\s+(EC\s+)?(PRIVATE|PUBLIC)\s+KEY/i.test(raw.privateKey) ||
    /BEGIN\s+(EC\s+)?(PRIVATE|PUBLIC)\s+KEY/i.test(raw.publicKey)
  ) {
    return {
      ok: false,
      logMessage:
        'VAPID key appears to be PEM-formatted instead of raw URL-safe Base64. Regenerate raw keys using "npx web-push generate-vapid-keys".',
      clientMessage:
        'Server VAPID keys must be raw URL-safe Base64 (not PEM format). Regenerate using "npx web-push generate-vapid-keys".',
    };
  }

  const pubBytes = decodeBase64UrlToBytes(publicKey);
  if (!pubBytes) {
    return {
      ok: false,
      logMessage: `VAPID_PUBLIC_KEY is not valid URL-safe Base64 without "=" padding (normalizedLength=${publicKey.length}).`,
      clientMessage:
        'Server VAPID_PUBLIC_KEY is malformed. Expected URL-safe Base64 without "=" padding.',
    };
  }
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    const hint =
      pubBytes.length === 32
        ? ' (decoded to 32 bytes — VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY may be swapped)'
        : '';
    return {
      ok: false,
      logMessage: `VAPID_PUBLIC_KEY decoded to ${pubBytes.length} bytes (expected 65-byte uncompressed P-256 key)${hint}.`,
      clientMessage: `Server VAPID_PUBLIC_KEY has an invalid format or length${hint}. Verify it matches the public key from "npx web-push generate-vapid-keys".`,
    };
  }

  const privBytes = decodeBase64UrlToBytes(privateKey);
  if (!privBytes) {
    return {
      ok: false,
      logMessage: `VAPID_PRIVATE_KEY is not valid URL-safe Base64 without "=" padding (normalizedLength=${privateKey.length}). Check for stray characters or placeholder text.`,
      clientMessage:
        'Server VAPID_PRIVATE_KEY is malformed. Expected URL-safe Base64 without "=" padding.',
    };
  }
  if (privBytes.length !== 32) {
    const hint =
      privBytes.length === 65
        ? ' (decoded to 65 bytes — VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY may be swapped)'
        : '';
    return {
      ok: false,
      logMessage: `VAPID_PRIVATE_KEY decoded to ${privBytes.length} bytes (expected 32-byte P-256 private key)${hint}.`,
      clientMessage: `Server VAPID_PRIVATE_KEY has an invalid length${hint}. Verify it matches the private key from "npx web-push generate-vapid-keys".`,
    };
  }

  return { ok: true, publicKey, privateKey, subject };
}

function isAllowedOrigin(origin: string, envFn: (name: string) => string = getEnv): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false;
  }

  const normalizedOrigin = parsed.origin.toLowerCase();

  // 1. Explicit allowlist from ALLOWED_ORIGINS or APP_URL secrets
  const configuredRaw = `${envFn('ALLOWED_ORIGINS')},${envFn('APP_URL')}`;
  const configuredOrigins = configuredRaw
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
  if (configuredOrigins.includes(normalizedOrigin)) {
    return true;
  }

  const host = parsed.hostname.toLowerCase();

  // 2. Local development origins
  if (host === 'localhost' || host === '127.0.0.1') {
    return true;
  }

  // 3. HTTPS Campusly production & preview hosts (Vercel, custom domain, AI Studio Cloud Run)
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
  if (requested.length === 0) {
    return REQUIRED_ALLOW_HEADERS;
  }
  return `${REQUIRED_ALLOW_HEADERS}, ${Array.from(new Set(requested)).join(', ')}`;
}

export function getCorsHeaders(
  req: Request,
  envFn: (name: string) => string = getEnv,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': buildAllowHeaders(req),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };

  const origin = (req.headers.get('origin') || '').trim();
  if (origin) {
    if (isAllowedOrigin(origin, envFn)) {
      headers['Access-Control-Allow-Origin'] = origin;
    } else {
      let hostLabel = 'invalid-origin';
      try {
        hostLabel = new URL(origin).host;
      } catch {
        // Keep safe placeholder
      }
      console.warn(
        `[send-push-notification] Rejected untrusted CORS origin host=${hostLabel}. Add it to ALLOWED_ORIGINS secret if this is your custom Campusly domain.`,
      );
    }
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

function getEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return 'unknown-provider';
  }
}

const DEFAULT_MEDIA_BUCKET = 'campusly-media';

/**
 * Resolves a sender's avatar value into a safe, publicly accessible absolute HTTPS URL.
 * Supports full HTTPS URLs (including Supabase Storage public URLs and OAuth avatars)
 * as well as relative Supabase Storage object paths. Rejects non-HTTPS, data:, blob:,
 * and private/loopback URLs.
 */
export function resolvePublicAvatarUrl(rawUrl: unknown, supabaseUrl: string): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) return '';

  const baseSupabase = supabaseUrl.trim().replace(/\/+$/, '');

  let candidate = trimmed;
  if (trimmed.startsWith('/storage/v1/object/public/') && baseSupabase) {
    candidate = `${baseSupabase}${trimmed}`;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !trimmed.startsWith('/')) {
    // Relative Supabase Storage key (e.g. "avatars/uid/photo.jpg")
    if (!baseSupabase || trimmed.includes('..')) return '';
    const encodedPath = trimmed
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    if (!encodedPath) return '';
    candidate = `${baseSupabase}/storage/v1/object/public/${DEFAULT_MEDIA_BUCKET}/${encodedPath}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function buildTargetUrl(row: Pick<NotificationRow, 'target_type' | 'target_id' | 'type'>): string {
  const params = new URLSearchParams();
  if (row.target_type === 'conversation' && row.target_id) {
    params.set('route', 'messages');
    params.set('conversation', row.target_id);
  } else if (row.target_type === 'profile' && row.target_id) {
    params.set('route', 'profile');
    params.set('uid', row.target_id);
  } else if (row.target_type === 'community' && row.target_id) {
    params.set('route', 'communities');
    params.set('community', row.target_id);
  } else if (row.target_type === 'quest' && row.target_id) {
    params.set('route', 'quests');
    params.set('quest', row.target_id);
  } else if (row.target_type === 'story' && row.target_id) {
    params.set('route', 'feed');
    params.set('story', row.target_id);
  } else if (row.target_type === 'study' && row.target_id) {
    params.set('route', 'study');
    params.set('space', row.target_id);
  } else if (row.target_type === 'lost_found') {
    params.set('route', 'lost_found');
    if (row.target_id) {
      params.set('lostFound', row.target_id);
    }
  } else if (row.target_type === 'arena') {
    params.set('route', 'arena');
    const [arenaMode, arenaRoom] = (row.target_id || '').split('::');
    if (arenaMode) {
      params.set('arenaMode', arenaMode);
    }
    if (arenaRoom) {
      params.set('room', arenaRoom);
    }
  } else if (row.target_type === 'post' && row.target_id) {
    params.set('route', 'feed');
    const [postId, commentId] = row.target_id.split('::');
    params.set('post', postId);
    if (commentId) {
      params.set('comment', commentId);
    }
  } else {
    params.set('route', 'notifications');
  }
  return `/?${params.toString()}`;
}

function describeProviderError(statusCode: number): string {
  if (statusCode === 404 || statusCode === 410) {
    return 'Subscription expired or revoked by browser; removed stale record.';
  }
  if (statusCode === 401 || statusCode === 403) {
    return (
      'Push provider rejected VAPID signature (HTTP ' +
      statusCode +
      '). Ensure frontend VITE_VAPID_PUBLIC_KEY matches server VAPID_PUBLIC_KEY and re-enable notifications.'
    );
  }
  if (statusCode === 400) {
    return 'Push provider rejected subscription payload (HTTP 400). Re-enable notifications on this device.';
  }
  if (statusCode === 429) {
    return 'Push provider rate-limited delivery temporarily (HTTP 429).';
  }
  if (statusCode > 0) {
    return `Push provider returned HTTP ${statusCode}.`;
  }
  return 'Network or encryption failure communicating with push provider.';
}

// @ts-expect-error Deno global in Supabase Edge Runtime
Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // 1. Handle CORS preflight immediately — before authentication or any request processing.
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    return await handlePushRequest(req, corsHeaders);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected server error';
    console.error('[send-push-notification] Unhandled exception:', msg);
    return jsonResponse({ error: 'Internal push delivery error.' }, 500, corsHeaders);
  }
});

async function handlePushRequest(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    console.warn('[send-push-notification] Rejected request with invalid JSON body.');
    return jsonResponse({ error: 'Invalid JSON payload' }, 400, corsHeaders);
  }

  const supabaseUrl = getEnv('SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      `[send-push-notification] Missing Supabase runtime secrets (supabaseUrl=${Boolean(supabaseUrl)}, serviceRole=${Boolean(serviceRoleKey)}).`,
    );
    return jsonResponse(
      { error: 'Supabase server runtime secrets are not configured.' },
      500,
      corsHeaders,
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const isTestAction = body.action === 'test';
  const isDailyHotTakeAction = body.action === 'daily_hot_take';
  const isUserAction = isTestAction || isDailyHotTakeAction;
  let authenticatedTestUserId = '';

  // --------------------------------------------------------------------------
  // 2. Authenticate caller BEFORE VAPID initialization or database queries.
  //    Path A (browser test / daily hot take) uses Supabase user JWT; Path B
  //    (webhook) uses mandatory WEBHOOK_SECRET header verification.
  // --------------------------------------------------------------------------
  if (isUserAction) {
    const authHeader = req.headers.get('authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      console.warn('[send-push-notification] Test push rejected: missing Authorization header.');
      return jsonResponse({ error: 'Missing Authorization header' }, 401, corsHeaders);
    }

    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      console.warn('[send-push-notification] Test push rejected: invalid or expired user JWT.');
      return jsonResponse(
        { error: 'Invalid or expired user session. Sign in again and retry.' },
        401,
        corsHeaders,
      );
    }
    authenticatedTestUserId = userData.user.id;
  } else {
    const webhookSecret = getEnv('WEBHOOK_SECRET');
    if (!webhookSecret) {
      console.error(
        '[send-push-notification] Webhook request rejected: WEBHOOK_SECRET is not configured on the server.',
      );
      return jsonResponse(
        { error: 'Webhook authentication secret is not configured on the server.' },
        500,
        corsHeaders,
      );
    }

    const provided = (req.headers.get('x-webhook-secret') || '').trim();
    if (!provided || !timingSafeEqualStrings(provided, webhookSecret)) {
      console.warn(
        '[send-push-notification] Rejected webhook call: missing or invalid x-webhook-secret header.',
      );
      return jsonResponse({ error: 'Unauthorized webhook caller' }, 401, corsHeaders);
    }
  }

  // --------------------------------------------------------------------------
  // 3. Validate & initialize VAPID keys cleanly (never log secret material).
  // --------------------------------------------------------------------------
  const vapidCheck = validateVapidConfig({
    publicKey: getEnv('VAPID_PUBLIC_KEY'),
    privateKey: getEnv('VAPID_PRIVATE_KEY'),
    subject: getEnv('VAPID_SUBJECT'),
  });

  if (!vapidCheck.ok) {
    console.error(`[send-push-notification] VAPID validation failed: ${vapidCheck.logMessage}`);
    return jsonResponse({ error: vapidCheck.clientMessage }, 500, corsHeaders);
  }

  try {
    webpush.setVapidDetails(vapidCheck.subject, vapidCheck.publicKey, vapidCheck.privateKey);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid VAPID configuration';
    console.error('[send-push-notification] webpush.setVapidDetails failed:', msg);
    return jsonResponse(
      {
        error:
          'Server VAPID configuration was rejected by Web Push library. Verify VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (URL-safe Base64 without "="), and VAPID_SUBJECT.',
      },
      500,
      corsHeaders,
    );
  }

  // --------------------------------------------------------------------------
  // Path A: Browser self-test or Daily Hot Take push ({ action: "test" | "daily_hot_take" })
  // --------------------------------------------------------------------------
  if (isUserAction) {
    const { data: subs, error: subsErr } = await adminClient
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth, notify_messages, notify_social')
      .eq('user_id', authenticatedTestUserId);

    if (subsErr) {
      console.error(
        '[send-push-notification] Failed to load subscriptions for test:',
        subsErr.message,
      );
      return jsonResponse({ error: 'Unable to read push subscriptions.' }, 500, corsHeaders);
    }

    const allRows = (subs || []) as PushSubRow[];
    const rows = isDailyHotTakeAction
      ? allRows.filter((s) => s.notify_social !== false)
      : allRows;
    if (rows.length === 0) {
      return jsonResponse(
        {
          sent: 0,
          failed: 0,
          removed: 0,
          subscriptionsFound: 0,
          vapidPublicKeyPrefix: vapidCheck.publicKey.slice(0, 8),
          results: [],
          message: 'No registered push subscriptions found for this account.',
        },
        200,
        corsHeaders,
      );
    }

    const todayKey = new Date().toISOString().slice(0, 10);
    const customTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : "Today's Hot Take is live — Vote now!";
    const customBody =
      typeof body.body === 'string' && body.body.trim()
        ? body.body.trim().slice(0, 240)
        : 'Vote Facts or Cap on Campus Arena to build your Mind-Reader streak.';

    const payload = isDailyHotTakeAction
      ? JSON.stringify({
          id: `daily-hot-take-${todayKey}`,
          title: customTitle,
          body: customBody,
          tag: `campusly-daily-hot-take-${todayKey}`,
          url: '/?route=arena&arenaMode=hot_takes',
          targetType: 'arena',
          targetId: 'hot_takes',
          type: 'arena',
          icon: '/pwa-192x192.png',
          badge: '/notification-badge.png',
          timestamp: Date.now(),
        })
      : JSON.stringify({
          id: `test-${Date.now()}`,
          title: 'Campusly push test succeeded',
          body: 'Delivered via Web Push + Service Worker. Background alerts are active on this device.',
          tag: `campusly-test-${Date.now()}`,
          url: '/?route=notifications',
          targetType: 'notifications',
          targetId: '',
          type: 'test',
          icon: '/pwa-192x192.png',
          badge: '/notification-badge.png',
          timestamp: Date.now(),
        });

    const summary = await deliverToSubscriptions(adminClient, rows, payload);
    console.info(
      `[send-push-notification] ${isDailyHotTakeAction ? 'daily_hot_take' : 'test'} user=${authenticatedTestUserId.slice(0, 8)} subs=${rows.length} sent=${summary.sent} failed=${summary.failed} removed=${summary.removed}`,
    );

    return jsonResponse(
      {
        ...summary,
        vapidPublicKeyPrefix: vapidCheck.publicKey.slice(0, 8),
      },
      200,
      corsHeaders,
    );
  }

  // --------------------------------------------------------------------------
  // Path B: Supabase Database Webhook on public.notifications INSERT
  // --------------------------------------------------------------------------
  const record = (body.record || body) as Partial<NotificationRow>;
  if (!record.recipient_id || !record.title) {
    return jsonResponse({ skipped: true, reason: 'Missing notification record' }, 200, corsHeaders);
  }

  const isDailyArenaSelfAlert =
    record.type === 'arena' && record.target_type === 'arena';

  // Never push notifications back to the actor themselves (except scheduled/daily Arena prompts)
  if (record.actor_id && record.actor_id === record.recipient_id && !isDailyArenaSelfAlert) {
    return jsonResponse({ skipped: true, reason: 'Self-notification ignored' }, 200, corsHeaders);
  }

  // Respect user's global push setting (defensive if row/column is absent)
  const { data: settings, error: settingsErr } = await adminClient
    .from('user_private_settings')
    .select('push_notifications')
    .eq('user_id', record.recipient_id)
    .maybeSingle();

  if (!settingsErr && settings && settings.push_notifications === false) {
    return jsonResponse({ skipped: true, reason: 'User disabled push' }, 200, corsHeaders);
  }

  // Respect muted conversation setting for direct messages & conversation mentions
  if (
    (record.type === 'message' ||
      (record.type === 'mention' && record.target_type === 'conversation')) &&
    record.target_id
  ) {
    const { data: convPref } = await adminClient
      .from('conversation_user_prefs')
      .select('is_muted')
      .eq('conversation_id', record.target_id)
      .eq('user_id', record.recipient_id)
      .maybeSingle();

    if (convPref?.is_muted) {
      return jsonResponse({ skipped: true, reason: 'Conversation muted' }, 200, corsHeaders);
    }
  }

  const { data: subs, error: subErr } = await adminClient
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth, notify_messages, notify_social')
    .eq('user_id', record.recipient_id);

  if (subErr) {
    console.error('[send-push-notification] Subscription lookup error:', subErr.message);
    return jsonResponse({ error: 'Subscription lookup failed' }, 500, corsHeaders);
  }

  if (!subs || subs.length === 0) {
    console.info(
      `[send-push-notification] webhook recipient=${record.recipient_id.slice(0, 8)} subs=0 skipped`,
    );
    return jsonResponse({ sent: 0, skipped: true, reason: 'No subscriptions' }, 200, corsHeaders);
  }

  const isMessage = record.type === 'message';
  const isCall = record.type === 'call';
  const isConversationMention =
    record.type === 'mention' && record.target_type === 'conversation';
  const eligible = (subs as PushSubRow[]).filter((sub) => {
    if (isMessage) return sub.notify_messages !== false;
    if (isCall || isConversationMention) {
      return sub.notify_messages !== false || sub.notify_social !== false;
    }
    return sub.notify_social !== false;
  });

  if (eligible.length === 0) {
    return jsonResponse({ sent: 0, skipped: true, reason: 'Filtered by category' }, 200, corsHeaders);
  }

  const targetUrl = buildTargetUrl({
    target_type: record.target_type || '',
    target_id: record.target_id || '',
    type: record.type || '',
  });

  // Reuse actor_avatar_url from the notification record for regular alerts;
  // for calls (or whenever actor_avatar_url is missing), also look up the
  // sender's live profiles.avatar_url so call notifications always show their real photo.
  let senderAvatarUrl = resolvePublicAvatarUrl(record.actor_avatar_url, supabaseUrl);
  if ((isCall || !senderAvatarUrl) && record.actor_id) {
    const { data: actorProfile, error: actorProfileErr } = await adminClient
      .from('profiles')
      .select('avatar_url')
      .eq('id', record.actor_id)
      .maybeSingle();

    if (actorProfileErr) {
      console.warn(
        '[send-push-notification] Unable to load sender avatar from profiles:',
        actorProfileErr.message,
      );
    } else if (actorProfile?.avatar_url) {
      const liveAvatar = resolvePublicAvatarUrl(actorProfile.avatar_url, supabaseUrl);
      if (liveAvatar) {
        senderAvatarUrl = liveAvatar;
      }
    }
  }

  const isIncomingCallAlert =
    isCall && /^incoming\b/i.test(String(record.title || '').trim());

  const payload = JSON.stringify({
    id: record.id || '',
    title: String(record.title).slice(0, 120),
    body: String(record.body || '').slice(0, 240),
    tag: isCall
      ? `campusly-call-${record.target_id || record.id || Date.now()}`
      : record.id || `campusly-${record.type || 'alert'}-${record.target_id || Date.now()}`,
    url: targetUrl,
    targetType: record.target_type || '',
    targetId: record.target_id || '',
    type: record.type || '',
    avatarUrl: senderAvatarUrl || undefined,
    icon: senderAvatarUrl || '/pwa-192x192.png',
    badge: '/notification-badge.png',
    timestamp: Date.now(),
  });

  const summary = await deliverToSubscriptions(
    adminClient,
    eligible,
    payload,
    isIncomingCallAlert ? 60 : 60 * 60 * 12,
  );
  console.info(
    `[send-push-notification] webhook notif=${(record.id || '').slice(0, 12)} recipient=${record.recipient_id.slice(0, 8)} eligible=${eligible.length} sent=${summary.sent} failed=${summary.failed} removed=${summary.removed}`,
  );

  return jsonResponse(summary, 200, corsHeaders);
}

async function deliverToSubscriptions(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  subs: PushSubRow[],
  payload: string,
  ttlSeconds = 60 * 60 * 12,
): Promise<DeliverySummary> {
  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];
  const results: DeliveryAttempt[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      const provider = getEndpointHost(sub.endpoint);
      try {
        const response = await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          {
            TTL: ttlSeconds,
            urgency: 'high',
          },
        );
        const statusCode =
          typeof response === 'object' && response !== null && 'statusCode' in response
            ? Number((response as { statusCode?: number }).statusCode) || 201
            : 201;
        sent += 1;
        results.push({ provider, statusCode, ok: true });
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode) || 0
            : 0;

        // 404 Not Found or 410 Gone means the subscription is permanently invalid
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        }

        const reason = describeProviderError(statusCode);
        console.warn(
          `[send-push-notification] delivery failed provider=${provider} status=${statusCode}`,
        );
        results.push({ provider, statusCode, ok: false, reason });
      }
    }),
  );

  if (expiredIds.length > 0) {
    const { error: delErr } = await adminClient
      .from('push_subscriptions')
      .delete()
      .in('id', expiredIds);
    if (delErr) {
      console.warn(
        '[send-push-notification] Failed to prune expired subscriptions:',
        delErr.message,
      );
    }
  }

  return {
    sent,
    failed,
    removed: expiredIds.length,
    subscriptionsFound: subs.length,
    results,
  };
}
