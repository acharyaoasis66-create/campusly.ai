# Campusly — Background Web Push & Phase 2 Migration Setup

Follow these steps once on your Supabase project and Vercel/hosting deployment to activate **closed-tab / background Web Push notifications** and the **Phase 2 database features** (Stories, Notes, duplicate-proof Comment Likes, and enhanced Messaging).

---

## 1. Run the Backward-Compatible SQL Migration

1. Open **Supabase Dashboard → SQL Editor**.
2. Paste and run the full contents of `supabase/migrations/20261215_phase2_expansion.sql`.
3. Existing profiles, posts, communities, and messages are completely preserved.
4. *(Optional)* Enable `pg_cron` in **Database → Extensions** and schedule hourly cleanup:
   ```sql
   select cron.schedule(
     'campusly-ephemeral-cleanup',
     '0 * * * *',
     $$select public.cleanup_expired_ephemeral_content();$$
   );
   ```
   *(Expired stories and notes are already hidden immediately by PostgreSQL RLS timestamp filtering even without `pg_cron`.)*

---

## 2. Generate VAPID Keys (One-Time)

Run locally in your terminal:

```bash
npx web-push generate-vapid-keys
```

You will receive a **Public Key** and a **Private Key**.
- **Public Key**: Safe for the browser (`VITE_VAPID_PUBLIC_KEY`).
- **Private Key**: Secret — store **only** in Supabase Edge Function Secrets (`VAPID_PRIVATE_KEY`), never in frontend `.env` or Git.

---

## 3. Configure Frontend Environment Variable

Add the VAPID **Public Key** to your hosting environment (e.g., **Vercel → Project Settings → Environment Variables** and your local `.env.local`):

```env
VITE_VAPID_PUBLIC_KEY="YOUR_GENERATED_PUBLIC_KEY"
```

Redeploy your frontend so the browser can register VAPID `PushManager` subscriptions.

---

## 4. Deploy the Supabase Edge Function & Set Secrets

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF

# Store secrets server-side only
supabase secrets set \
  VAPID_PUBLIC_KEY="YOUR_GENERATED_PUBLIC_KEY" \
  VAPID_PRIVATE_KEY="YOUR_GENERATED_PRIVATE_KEY" \
  VAPID_SUBJECT="mailto:your-email@example.com" \
  WEBHOOK_SECRET="choose-a-strong-random-secret"

# Deploy the push delivery function
supabase functions deploy send-push-notification --no-verify-jwt
```

> Note: `--no-verify-jwt` lets the Supabase Database Webhook call the function using `x-webhook-secret`, while the self-test action (`{ "action": "test" }`) independently verifies the caller's Supabase user JWT.

---

## 5. Wire the Supabase Database Webhook

1. Open **Supabase Dashboard → Database → Webhooks → Create a new hook**.
2. Configure:
   - **Name**: `campusly-push-on-notification`
   - **Table**: `public.notifications`
   - **Events**: `INSERT`
   - **Type**: `Supabase Edge Functions` → select `send-push-notification`
   - **HTTP Headers**: add `x-webhook-secret` = `<same WEBHOOK_SECRET you set above>`
3. Click **Confirm**.

---

## 6. Verify Closed-Tab Notifications

1. Open your deployed Campusly URL in a full browser tab (not inside an iframe).
2. Go to **Settings → Notifications & Alerts** and turn on **Background push alerts**.
3. Click **Send test** — your device should receive a real push notification routed through the Edge Function & Service Worker.
4. Close the Campusly tab completely and send a message or react from a second account — the OS notification arrives and clicking it opens the exact Campusly chat, post, profile, or story.

### Platform Notes
- **Desktop Chrome, Edge, Firefox, Safari (macOS 13+)**: Full background Web Push supported in normal tabs and installed PWAs.
- **Android Chrome / Edge / Firefox**: Full background Web Push supported.
- **iPhone / iPad (iOS 16.4+)**: Apple requires adding Campusly to the **Home Screen** (`Share → Add to Home Screen`) and enabling notifications from the installed Home Screen app.
