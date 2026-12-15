// ============================================================================
// Campusly — Supabase Edge Function: send-push-notification
//
// Delivers genuine VAPID Web Push notifications via RFC 8291 encryption even
// when the Campusly browser tab, browser window, or installed PWA is closed.
//
// Supported invocations:
//   1. Supabase Database Webhook on `public.notifications` INSERT
//      (verified via `x-webhook-secret` header against WEBHOOK_SECRET)
//   2. Authenticated self-test POST `{ action: "test" }` with user's Bearer JWT
//      returning real per-device push provider delivery diagnostics.
//
// Required Edge Function Secrets (NEVER expose private keys to frontend):
//   - VAPID_PUBLIC_KEY
//   - VAPID_PRIVATE_KEY
//   - VAPID_SUBJECT             (e.g. "mailto:support@campusly.app")
//   - SUPABASE_URL              (injected automatically by Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (injected automatically by Supabase)
//   - WEBHOOK_SECRET            (shared secret for Database Webhook header)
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

const BASE_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-webhook-secret, x-region, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (origin && /^https?:\/\//i.test(origin)) {
    return {
      ...BASE_CORS_HEADERS,
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
    };
  }
  return BASE_CORS_HEADERS;
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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
  } else if (row.target_type === 'post' && row.target_id) {
    params.set('route', 'feed');
    params.set('post', row.target_id);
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
    return 'Push provider rejected VAPID signature (HTTP ' + statusCode + '). Ensure frontend VITE_VAPID_PUBLIC_KEY matches server VAPID_PUBLIC_KEY and re-enable notifications.';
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

  if (req.method === 'OPTIONS') {
    // HTTP 204 must have a null body per the Fetch specification
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    return await handlePushRequest(req, corsHeaders);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected server error';
    console.error('[send-push-notification] Unhandled error:', msg);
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

  // @ts-expect-error Deno env
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  // @ts-expect-error Deno env
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  // @ts-expect-error Deno env
  const vapidPublicKey = (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim();
  // @ts-expect-error Deno env
  const vapidPrivateKey = (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim();
  // @ts-expect-error Deno env
  const vapidSubject = (Deno.env.get('VAPID_SUBJECT') || 'mailto:notifications@campusly.app').trim();
  // @ts-expect-error Deno env
  const webhookSecret = (Deno.env.get('WEBHOOK_SECRET') || '').trim();

  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    console.error('[send-push-notification] Missing required server environment secrets.');
    return jsonResponse(
      {
        error: 'Web Push server secrets (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY) are not configured.',
      },
      500,
      corsHeaders,
    );
  }

  try {
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid VAPID configuration';
    console.error('[send-push-notification] Invalid VAPID details:', msg);
    return jsonResponse(
      {
        error:
          'Server VAPID configuration is invalid. Verify VAPID_SUBJECT starts with mailto: or https:// and keys are URL-safe base64.',
      },
      500,
      corsHeaders,
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400, corsHeaders);
  }

  // --------------------------------------------------------------------------
  // Path A: Authenticated user self-test push ({ action: "test" })
  // --------------------------------------------------------------------------
  if (body.action === 'test') {
    const authHeader = req.headers.get('authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401, corsHeaders);
    }

    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Invalid user token' }, 401, corsHeaders);
    }

    const { data: subs, error: subsErr } = await adminClient
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth, notify_messages, notify_social')
      .eq('user_id', userData.user.id);

    if (subsErr) {
      console.error('[send-push-notification] Failed to load subscriptions for test:', subsErr.message);
      return jsonResponse({ error: 'Unable to read push subscriptions.' }, 500, corsHeaders);
    }

    const rows = (subs || []) as PushSubRow[];
    if (rows.length === 0) {
      return jsonResponse(
        {
          sent: 0,
          failed: 0,
          removed: 0,
          subscriptionsFound: 0,
          vapidPublicKeyPrefix: vapidPublicKey.slice(0, 8),
          results: [],
          message: 'No registered push subscriptions found for this account.',
        },
        200,
        corsHeaders,
      );
    }

    const payload = JSON.stringify({
      id: `test-${Date.now()}`,
      title: 'Campusly push test succeeded',
      body: 'Delivered via Web Push + Service Worker. Background alerts are active on this device.',
      tag: `campusly-test-${Date.now()}`,
      url: '/?route=notifications',
      targetType: 'notifications',
      targetId: '',
      type: 'test',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      timestamp: Date.now(),
    });

    const summary = await deliverToSubscriptions(adminClient, rows, payload);
    console.info(
      `[send-push-notification] test user=${userData.user.id.slice(0, 8)} subs=${rows.length} sent=${summary.sent} failed=${summary.failed} removed=${summary.removed}`,
    );

    return jsonResponse(
      {
        ...summary,
        vapidPublicKeyPrefix: vapidPublicKey.slice(0, 8),
      },
      200,
      corsHeaders,
    );
  }

  // --------------------------------------------------------------------------
  // Path B: Supabase Database Webhook on public.notifications INSERT
  // --------------------------------------------------------------------------
  if (webhookSecret) {
    const provided = (req.headers.get('x-webhook-secret') || '').trim();
    if (!provided || !timingSafeEqualStrings(provided, webhookSecret)) {
      console.warn('[send-push-notification] Rejected webhook call with invalid x-webhook-secret.');
      return jsonResponse({ error: 'Unauthorized webhook caller' }, 401, corsHeaders);
    }
  }

  const record = (body.record || body) as Partial<NotificationRow>;
  if (!record.recipient_id || !record.title) {
    return jsonResponse({ skipped: true, reason: 'Missing notification record' }, 200, corsHeaders);
  }

  // Never push notifications back to the actor themselves
  if (record.actor_id && record.actor_id === record.recipient_id) {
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

  // Respect muted conversation setting for direct messages
  if (record.type === 'message' && record.target_id) {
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
  const eligible = (subs as PushSubRow[]).filter((sub) =>
    isMessage ? sub.notify_messages !== false : sub.notify_social !== false,
  );

  if (eligible.length === 0) {
    return jsonResponse({ sent: 0, skipped: true, reason: 'Filtered by category' }, 200, corsHeaders);
  }

  const targetUrl = buildTargetUrl({
    target_type: record.target_type || '',
    target_id: record.target_id || '',
    type: record.type || '',
  });

  const payload = JSON.stringify({
    id: record.id || '',
    title: String(record.title).slice(0, 120),
    body: String(record.body || '').slice(0, 240),
    tag: record.id || `campusly-${record.type || 'alert'}-${record.target_id || Date.now()}`,
    url: targetUrl,
    targetType: record.target_type || '',
    targetId: record.target_id || '',
    type: record.type || '',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    timestamp: Date.now(),
  });

  const summary = await deliverToSubscriptions(adminClient, eligible, payload);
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
            TTL: 60 * 60 * 12,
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
      console.warn('[send-push-notification] Failed to prune expired subscriptions:', delErr.message);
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
