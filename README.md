# storekit-notifications

A Cloudflare Worker template that receives [App Store Server Notifications V2](https://developer.apple.com/documentation/appstoreservernotifications), writes them to your own D1 database, and optionally pushes a Bark alert to your phone.

You do not need RevenueCat, Adapty, or any other subscription middleman. The Worker verifies Apple's JWS with public Apple Root CA certificates. It does **not** need an App Store Server API `.p8` key on the receive path.

这是一个可自己部署的 Cloudflare Worker 模板：用 Apple 官方 App Store Server Notifications V2 接收订阅开通、续费、退款和优惠码事件，写入 D1，并可选用 Bark 推到手机。接收端不需要 App Store 私钥。

## Why this exists

StoreKit 2 already talks to Apple. If you only need “someone subscribed / renewed / refunded” in your own database, a Worker that speaks Apple’s notification protocol is enough.

RevenueCat is a good product when you want their dashboard, charts, and SDK. This template is for the other case: keep the Apple payload, keep the database, skip the extra vendor.

## Architecture

```text
Apple
  POST { signedPayload }          compact JWS
        │
        ▼
Worker HTTP
  GET  /health
  POST /apple/storekit/production
  POST /apple/storekit/sandbox
        │  1. reject non-JWS / oversized bodies with 400
        │  2. production: Queue.send, then 200 (503 if enqueue fails)
        │  3. sandbox: 200, no queue (unless RECORD_SANDBOX=true)
        ▼
Queue consumer
        │  a. decode notificationUUID without verifying
        │  b. INSERT raw row, verify_status='pending'
        │     ON CONFLICT(notification_uuid) DO NOTHING
        │  c. SignedDataVerifier (offline, no OCSP)
        │  d. UPDATE commerce fields, verify_status='ok'
        │  e. Bark only when this row first becomes ok
        ▼
D1  +  optional Bark
```

The order is the point. Apple retries on 4xx/5xx and treats 2xx as success. If you verify in the HTTP handler and crash after Apple already got 200, the event is gone. This template accepts the payload durably first (queue, then D1), then verifies.

Sandbox yearly subscriptions follow an accelerated clock and fire `DID_RENEW` about once an hour. By default those requests still return 200 so Apple does not retry, but they are not queued, stored, or pushed.

## Prerequisites

- A Cloudflare account
- An app in App Store Connect with auto-renewable subscriptions
- Node 22+
- Optional: [Bark](https://github.com/Finb/Bark) on your phone for owner alerts
- Optional: an In-App Purchase key (`.p8`) only if you want to ask Apple to send a test notification. Keep it off this machine’s git tree.

```bash
npm install
npm run check
npm test
```

## Configure your app

Edit `wrangler.jsonc` (or copy `wrangler.example.jsonc` over it):

| var | what to put |
| --- | --- |
| `APPLE_BUNDLE_ID` | iOS bundle ID, e.g. `com.example.app` |
| `APPLE_APP_ID` | Numeric Apple App ID from App Store Connect → App Information. Production verification needs this number. |
| `APP_DISPLAY_NAME` | Prefix on Bark titles. Default `My App`. |
| `BARK_GROUP` | Bark group. Default is `APP_DISPLAY_NAME`. |
| `ALERT_LOCALE` | `en` (default) or `zh-CN`. |
| `RECORD_SANDBOX` | `false` (default). Set `true` only if you want sandbox rows in D1. |

## Deploy

About fifteen minutes if Cloudflare and App Store Connect are already set up.

```bash
npm install
npx wrangler login
npx wrangler d1 create storekit-notifications
npx wrangler queues create storekit-notification-events
```

Paste the D1 `database_id` UUID into `wrangler.jsonc`. Keep the `database_name` and queue name in sync with the npm scripts.

```bash
npm run db:migrate:remote
npx wrangler secret put BARK_DEVICE_KEY
# optional, if you self-host Bark:
# npx wrangler secret put BARK_SERVER
npm run deploy
```

`BARK_DEVICE_KEY` is optional. Without it, events still land in D1 and Bark is skipped.

Confirm the Worker is up:

```bash
curl https://storekit-notifications.<your-subdomain>.workers.dev/health
# {"status":"ok"}
```

## Custom domain (optional)

`workers.dev` is enough. Apple only needs a public HTTPS URL.

To use your own hostname, uncomment the `routes` example in `wrangler.jsonc`:

```jsonc
"routes": [
  { "pattern": "apple.example.com", "custom_domain": true }
]
```

Redeploy, then use that host in App Store Connect.

## App Store Connect URLs

In [App Store Connect](https://appstoreconnect.apple.com):

1. Open the app.
2. Sidebar → General → App Information.
3. App Store Server Notifications.

Production:

```text
https://storekit-notifications.<your-subdomain>.workers.dev/apple/storekit/production
```

Sandbox:

```text
https://storekit-notifications.<your-subdomain>.workers.dev/apple/storekit/sandbox
```

Choose **Version 2** for both. If you skip the sandbox URL, Apple sends sandbox traffic to the production URL. This template still drops unrecorded sandbox messages in the queue consumer, but you should set both URLs.

## Security

- These endpoints must be public. Do **not** put Cloudflare Access, an interactive bot challenge, or HTTP basic auth in front of them. Apple will not complete a login.
- The receive path does not use an App Store private key. It verifies the JWS with Apple Root CA G2 and G3 (see `src/appleRootCAs.generated.ts`).
- A `.p8` In-App Purchase key is only for `scripts/request-apple-test-notification.mjs`. Never commit it. `*.p8` is gitignored.
- `BARK_DEVICE_KEY` is a secret, not a wrangler var.

## Bark

Bark’s URL looks like `https://api.day.app/<key>/...`. The `<key>` segment is `BARK_DEVICE_KEY`. It is **not** the 64-character APNs device token shown in some Bark screens.

Owner alerts fire after a **production** row first becomes `verify_status='ok'`. Default types:

`SUBSCRIBED`, `DID_RENEW`, `DID_FAIL_TO_RENEW`, `EXPIRED`, `GRACE_PERIOD_EXPIRED`, `DID_CHANGE_RENEWAL_STATUS`, `REFUND`, `REFUND_REVERSED`, `REVOKE`, `OFFER_REDEEMED`, `TEST`

Titles distinguish:

- paid start
- introductory offer / free trial (`offerType=1`, `FREE_TRIAL`)
- promotional offer (`offerType=2`)
- offer code (`offerType=3`)
- win-back (`offerType=4`)

The body includes storefront, currency and price, Family Sharing, and expiry when Apple sends them.

**Offer codes:** the first successful redemption is usually `SUBSCRIBED` + subtype `INITIAL_BUY` + `offerType=3`, not `OFFER_REDEEMED`. Do not listen only for `OFFER_REDEEMED`.

If verification fails after the raw row is stored, Bark sends a processing-failure alert. If Bark itself fails, the Worker logs the error and still acks the queue message so Apple/Queue retries cannot double-notify.

Local Bark test, no Apple involved:

```bash
export BARK_DEVICE_KEY="your-bark-device-key"
export APP_DISPLAY_NAME="My App"
npm run bark:test
```

## Sandbox

`RECORD_SANDBOX` defaults to `false`.

Sandbox auto-renewable yearly subscriptions renew on Apple’s accelerated clock, roughly hourly. Recording them fills D1 with noise and can spam Bark if you ever turn alerts on for sandbox.

The HTTP handler still returns 200 after a compact-JWS check so Apple stops retrying. The queue consumer also skips sandbox messages if one is enqueued by mistake.

Set `RECORD_SANDBOX` to `"true"` only when you want sandbox history. Alerts stay production-only.

## See recent events

```bash
npm run events:tail
npm run events:recent
```

Ask Apple to send a `TEST` notification (needs a `.p8` kept outside the repo):

```bash
export APPLE_BUNDLE_ID="com.example.app"
export APPLE_IAP_KEY_PATH="/absolute/path/to/SubscriptionKey_XXXXXXXXXX.p8"
export APPLE_IAP_KEY_ID="XXXXXXXXXX"
export APPLE_IAP_ISSUER_ID="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
npm run apple:test:sandbox
```

That hits Apple’s App Store Server API, which then POSTs to the sandbox URL you configured. With the default `RECORD_SANDBOX=false`, you will see a 200 and a log line, not a D1 row. Use `apple:test:production` against the production URL, or set `RECORD_SANDBOX=true` while testing.

Regenerate Apple Root CA bundles if Apple rotates them:

```bash
./scripts/fetch-apple-root-cas.sh
```

## Common pitfalls

These are production lessons. Do not “simplify” them away.

1. **Acknowledge only after the payload is durable.** Verifying in `fetch`, returning 200, then failing later means Apple records SUCCESS and you have nothing. Queue first (or you will lose events). This template inserts the raw row before `SignedDataVerifier` runs.
2. **Turn OCSP off in Workers.** Apple’s library uses `node-fetch` and `response.buffer()` for online checks. That path is unreliable on Workers. A failed OCSP check after HTTP 200 leaves D1 empty. `enableOnlineChecks = false`.
3. **`nodejs_compat` + dynamic import.** `jsrsasign` (pulled in by `@apple/app-store-server-library`) generates random state when the module loads. Workers forbid that at global scope. The verifier is created with `await import(...)` inside the queue handler, never at module top level.
4. **Sandbox yearly renewals are noisy.** About one `DID_RENEW` per hour. Default is ack-and-drop.
5. **Offer-code first purchase is `SUBSCRIBED` + `offerType=3`.** Not `OFFER_REDEEMED`.
6. **Do not protect this Worker with Cloudflare Access.** Apple’s servers will not pass an identity prompt.

## What this is not

- Not a full App Store Server API client (history lookup, subscription status). V1 of this template only receives notifications.
- Not a multi-tenant SaaS console. One Worker, one app, you deploy it.
- Not a RevenueCat replacement dashboard.

## License

MIT
