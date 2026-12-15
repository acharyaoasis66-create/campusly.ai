// ============================================================================
// Campusly — Supabase Edge Function: send-push-notification
//
// Delivers genuine VAPID Web Push notifications even when the Campusly browser
// tab or PWA is closed.
//
// Supported invocations:
//   1. Supabase Database Webhook on `public.notifications` INSERT
//      (verified via `x-webhook-secret` header when WEBHOOK_SECRET is set)
//   2. Authenticated self-test POST `{ action: "test" }` with user's Bearer JWT
//      so users can verify real background Web Push delivery from Settings.
//
// Required Edge Function Secrets (NEVER put private keys in frontend code):
//   - VAPID_PUBLIC_KEY
//   - VAPID_PRIVATE_KEY
//   - VAPID_SUBJECT          (e.g. "mailto:support@campusly.app")
//   - SUPABASE_URL           (injected automatically by Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (injected automatically by Supabase)
//   - WEBHOOK_SECRET         (optional shared secret for Database Webhook header)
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

const ALLOWED_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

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

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (origin) {
    return {
      ...ALLOWED_CORS_HEADERS,
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
    };
  }
  return ALLOWED_CORS_HEADERS;
}

// @ts-expect-error Deno global in Supabase Edge Runtime
Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // @ts-expect-error Deno env
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  // @ts-expect-error Deno env
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  // @ts-expect-error Deno env
  const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY') || '';
  // @ts-expect-error Deno env
  const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  // @ts-expect-error Deno env
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:notifications@campusly.app';
  // @ts-expect-error Deno env
  const webhookSecret = Deno.env.get('WEBHOOK_SECRET') || '';

  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    return new Response(
      JSON.stringify({
        error: 'Web Push server secrets (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY) are not configured.',
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Path A: Authenticated user self-test push
  if (body.action === 'test') {
    const authHeader = req.headers.get('authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Invalid user token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: subs } = await adminClient
      .from('push_subscriptions')
      .select('*')
      .eq('user_id', userData.user.id);

    const rows = (subs || []) as PushSubRow[];
    if (rows.length === 0) {
      return new Response(
        JSON.stringify({ sent: 0, message: 'No registered push subscriptions for this account.' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const payload = JSON.stringify({
      title: 'Campusly push notifications work!',
      body: 'Background alerts are active — even when Campusly is closed.',
      tag: `campusly-test-${Date.now()}`,
      url: '/?route=notifications',
      targetType: 'notifications',
      targetId: '',
      type: 'test',
    });

    const result = await deliverToSubscriptions(adminClient, rows, payload);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Path B: Supabase Database Webhook on public.notifications INSERT
  if (webhookSecret) {
    const provided = req.headers.get('x-webhook-secret') || '';
    if (provided !== webhookSecret) {
      return new Response(JSON.stringify({ error: 'Unauthorized webhook caller' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  }

  const record = (body.record || body) as Partial<NotificationRow>;
  if (!record.recipient_id || !record.title) {
    return new Response(JSON.stringify({ skipped: true, reason: 'Missing notification record' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Never push notifications back to the actor themselves
  if (record.actor_id && record.actor_id === record.recipient_id) {
    return new Response(JSON.stringify({ skipped: true, reason: 'Self-notification ignored' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Respect user's global push setting & conversation mute setting
  const { data: settings } = await adminClient
    .from('user_private_settings')
    .select('push_notifications')
    .eq('user_id', record.recipient_id)
    .maybeSingle();

  if (settings && settings.push_notifications === false) {
    return new Response(JSON.stringify({ skipped: true, reason: 'User disabled push' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (record.type === 'message' && record.target_id) {
    const { data: convPref } = await adminClient
      .from('conversation_user_prefs')
      .select('is_muted')
      .eq('conversation_id', record.target_id)
      .eq('user_id', record.recipient_id)
      .maybeSingle();

    if (convPref?.is_muted) {
      return new Response(JSON.stringify({ skipped: true, reason: 'Conversation muted' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  }

  const { data: subs, error: subErr } = await adminClient
    .from('push_subscriptions')
    .select('*')
    .eq('user_id', record.recipient_id);

  if (subErr || !subs || subs.length === 0) {
    return new Response(JSON.stringify({ sent: 0, skipped: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const isMessage = record.type === 'message';
  const eligible = (subs as PushSubRow[]).filter((sub) =>
    isMessage ? sub.notify_messages !== false : sub.notify_social !== false,
  );

  if (eligible.length === 0) {
    return new Response(JSON.stringify({ sent: 0, skipped: true, reason: 'Filtered by category' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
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
    tag: record.id || `campusly-${record.type}-${record.target_id || Date.now()}`,
    url: targetUrl,
    targetType: record.target_type || '',
    targetId: record.target_id || '',
    type: record.type || '',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  });

  const result = await deliverToSubscriptions(adminClient, eligible, payload);
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});

async function deliverToSubscriptions(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  subs: PushSubRow[],
  payload: string,
): Promise<{ sent: number; failed: number; removed: number }> {
  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 60 * 60 * 12 },
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        // 404 Not Found or 410 Gone means the subscription is permanently invalid
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        }
      }
    }),
  );

  if (expiredIds.length > 0) {
    await adminClient.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return { sent, failed, removed: expiredIds.length };
}
