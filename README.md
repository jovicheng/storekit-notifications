<div align="center">

# storekit-notifications

Self-hosted [App Store Server Notifications V2](https://developer.apple.com/documentation/appstoreservernotifications).<br />
Cloudflare Worker + D1. Optional [Bark](https://github.com/Finb/Bark) alerts. No RevenueCat.

[English](README.md) · [简体中文](README.zh-CN.md)

[![CI](https://github.com/jovicheng/storekit-notifications/actions/workflows/ci.yml/badge.svg)](https://github.com/jovicheng/storekit-notifications/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Bun](https://img.shields.io/badge/Bun-1-FBF0DF?logo=bun&logoColor=black)](https://bun.sh)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

</div>

Apple POSTs a signed JWS when someone subscribes, renews, refunds, or redeems an offer. This Worker verifies that JWS with public Apple Root CAs, writes the event to your D1 database, and can ping your phone. The receive path does **not** use an App Store Server API `.p8` key.

Using Cursor, Claude Code, Codex, or another coding agent? Copy the [prompt for AI agents](#for-ai-agents).

---

## Why this exists

StoreKit 2 already completes the purchase on device. Everything that happens *after* that still lives on Apple's servers:

- a yearly subscription renews
- a payment fails and later recovers
- a user refunds through Apple Support
- someone redeems an offer code
- Family Sharing grants or revokes access

If Apple cannot POST those events to a URL you control, your backend never hears about them.

The usual answers:

| | This repo | RevenueCat / Adapty | Your own Node/Go server |
| --- | --- | --- | --- |
| Where events live | Your [D1](https://developers.cloudflare.com/d1/) database | Their cloud | Your database |
| Cost at indie volume | [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) is enough | A cut of revenue, or a seat | A VPS plus the pager |
| Receive-path `.p8` | Not required | Their SDK | Often yes |
| Owner phone ping | Optional Bark | Their dashboard / Slack | You build it |
| Charts / audience | `wrangler d1` / SQL | Full product | You build it |

RevenueCat is the right product if you want their dashboard, charts, and SDK. This repo is the other case: keep the Apple payload, keep the database, skip the extra vendor.

---

## What it does

- Accepts Version 2 notifications at separate **production** and **sandbox** URLs
- Acknowledges Apple only after the payload is on a [Cloudflare Queue](https://developers.cloudflare.com/queues/) (or returns 503 so Apple retries)
- Inserts the raw JWS first (`verify_status = pending`), then verifies with [`@apple/app-store-server-library`](https://github.com/apple/app-store-server-library-node)
- Deduplicates on `notificationUUID` so Apple retries and Queue retries cannot double-write
- Stores product, price, storefront, offer type, Family Sharing, and `appAccountToken`
- Optional Bark alert after a **production** row first becomes `ok`
- Drops sandbox yearly noise by default (accelerated `DID_RENEW` is about once an hour)

It is not an entitlement API, not Get Transaction History, and not a multi-tenant SaaS console. One Worker, one app, you deploy it.

---

## How it works

Apple retries on HTTP 4xx/5xx and treats 2xx as success. If you verify in `fetch`, return 200, then crash, Apple records SUCCESS and you have nothing. This Worker accepts the payload durably first, then verifies.

```mermaid
sequenceDiagram
    autonumber
    participant Apple
    participant Worker
    participant Queue
    participant D1
    participant Bark

    Apple->>Worker: POST { signedPayload }
    Worker->>Worker: reject non-JWS / oversized body (400)
    alt sandbox and RECORD_SANDBOX is not true
        Worker-->>Apple: 200 (ack, do not queue)
    else production, or sandbox recording on
        Worker->>Queue: send
        Queue-->>Worker: accepted
        Worker-->>Apple: 200
        Queue->>D1: INSERT pending ON CONFLICT DO NOTHING
        Queue->>Queue: SignedDataVerifier (offline, no OCSP)
        Queue->>D1: UPDATE commerce fields, verify_status = ok
        opt production, first ok, alert type
            Queue->>Bark: owner alert
        end
    end
```

1. HTTP handler: compact-JWS check only. Production goes on the queue, then 200. Queue failure is 503.
2. Queue consumer: decode `notificationUUID` without verifying, insert the raw row, verify, update.
3. Bark runs only when that UPDATE actually flipped the row to `ok`. A later retry will not alert again.
4. If Bark itself fails, the event is already stored. The consumer logs the error and acks, so Queue retries cannot double-notify.

---

## For AI agents

Paste this into Cursor, Claude Code, Codex, Windsurf, or any agent that can run a terminal. It should clone this repo, fill `wrangler.jsonc`, create D1 and the queue, deploy, and hand you the App Store Connect URLs. You still complete Cloudflare login and App Store Connect in the browser.

```text
You are setting up storekit-notifications for my iOS app.

Repo: https://github.com/jovicheng/storekit-notifications
Job: deploy a self-hosted App Store Server Notifications V2 endpoint on Cloudflare.

What this is
- Cloudflare Worker + Queue + D1.
- Apple POSTs a signed JWS to my URL. The Worker stores the event in my D1.
- Optional Bark push to my phone after a production row first verifies.
- Not RevenueCat. Not an entitlement API. Not App Store Server API (history / status / consumption).
- One Worker, one app. Do not rewrite this as Express, Hono, AWS, or a multi-tenant SaaS.

Tooling
- Bun 1.2+ only. Never npm, npx, yarn, pnpm, or tsx.
- Wrangler via `bunx wrangler` and `bun run`.
- Tests: `bun test`. Types: `bun run check`.

Ask me before you invent values
- APPLE_BUNDLE_ID (e.g. com.example.app)
- APPLE_APP_ID (numeric Apple ID from App Store Connect → App Information)
- APP_DISPLAY_NAME and ALERT_LOCALE (`en` or `zh-CN`)
- Whether I want Bark, and the Bark device key if yes
- Whether I am already logged into Cloudflare
- Optional custom domain

Steps
1. If this directory is not the repo, clone it:
   git clone https://github.com/jovicheng/storekit-notifications.git
   cd storekit-notifications
2. bun install && bun test
3. Use wrangler.example.jsonc as the template if needed. Set APPLE_BUNDLE_ID, APPLE_APP_ID, APP_DISPLAY_NAME, ALERT_LOCALE in wrangler.jsonc. Leave database_id as YOUR_D1_DATABASE_ID until D1 exists.
4. bunx wrangler login
   I complete the browser flow.
5. bunx wrangler d1 create storekit-notifications
   bunx wrangler queues create storekit-notification-events
   Paste the printed D1 UUID into wrangler.jsonc database_id. Keep database_name and the queue name matching package.json scripts.
6. bun run db:migrate:remote
7. If I want Bark:
   bunx wrangler secret put BARK_DEVICE_KEY
   That key is the URL segment in https://api.day.app/<key>/... — not the 64-character APNs token. Self-hosted Bark also needs BARK_SERVER.
8. bun run deploy
9. curl https://storekit-notifications.<subdomain>.workers.dev/health
   Must return {"status":"ok"}.
10. Give me these App Store Connect URLs. Set Version 2 on both.
    Production: https://storekit-notifications.<subdomain>.workers.dev/apple/storekit/production
    Sandbox:    https://storekit-notifications.<subdomain>.workers.dev/apple/storekit/sandbox
    Path: the app → General → App Information → App Store Server Notifications.
11. Optional proof: I provide a .p8 In-App Purchase key kept outside this git tree, plus Key ID and Issuer ID.
    bun run apple:test:production
    bun run events:recent
    Sandbox TEST with default RECORD_SANDBOX=false returns 200 and does not insert a D1 row.

Hard rules — do not "simplify" these
- Acknowledge Apple only after the payload is on the Queue (200 after queue send, 503 if queue fails). Never verify in fetch, return 200, then persist.
- Insert the raw JWS (verify_status = pending) before SignedDataVerifier runs.
- Keep enableOnlineChecks = false. OCSP uses node-fetch + response.buffer() and is unsafe on Workers.
- Keep compatibility_flags: ["nodejs_compat"]. Create the Apple verifier with await import(...) inside the queue handler, never at module top level (jsrsasign mutates state on import).
- Do not put Cloudflare Access, a bot challenge, or HTTP basic auth in front of these routes. Apple will not log in.
- Default RECORD_SANDBOX is "false". Sandbox yearly subscriptions fire DID_RENEW about once an hour.
- First successful offer-code redemption is usually SUBSCRIBED + subtype INITIAL_BUY + offerType 3, not OFFER_REDEEMED.
- If Bark fails, ack the queue message. The row is already in D1. Retrying notifies twice.
- Never commit .p8 / .p12 / .pem / .key / .cer, BARK_DEVICE_KEY, .dev.vars, a production D1 UUID, or a real APPLE_APP_ID. Do not add package-lock.json.

Done when
- bun test passes
- GET /health returns {"status":"ok"}
- I have production and sandbox URLs to paste into App Store Connect
```

Manual setup is below if you are not using an agent.

---

## Setup

About fifteen minutes if Cloudflare and App Store Connect are already open.

### Prerequisites

- A [Cloudflare](https://dash.cloudflare.com/sign-up) account. Workers Free includes Queues (10,000 operations/day) and D1. JWS verification runs in the queue consumer; if you hit the 10 ms CPU limit, [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) ($5/month) raises it.
- An app in [App Store Connect](https://appstoreconnect.apple.com) with auto-renewable subscriptions
- [Bun](https://bun.sh) 1.2+
- Optional: [Bark](https://github.com/Finb/Bark) on your phone
- Optional: an In-App Purchase key (`.p8`) only to ask Apple for a TEST notification. Keep it off this git tree. `*.p8` is gitignored.

### 1. Clone and install

```bash
git clone https://github.com/jovicheng/storekit-notifications.git
cd storekit-notifications
bun install
bun test
```

### 2. Put your app identity in `wrangler.jsonc`

Copy `wrangler.example.jsonc` over `wrangler.jsonc` if you want a clean start, then set:

| Field | Where to get it |
| --- | --- |
| `APPLE_BUNDLE_ID` | Xcode, or App Store Connect → App Information → Bundle ID. Example: `com.example.app` |
| `APPLE_APP_ID` | App Store Connect → App Information → **Apple ID** (the numeric one). Production JWS verification requires this number. |
| `APP_DISPLAY_NAME` | Prefix on Bark titles. Default `My App`. |
| `ALERT_LOCALE` | `en` (default) or `zh-CN`. |
| `RECORD_SANDBOX` | `"false"` (default). Set `"true"` only if you want sandbox rows in D1. |

Leave `database_id` as a placeholder until the next step.

### 3. Create the Cloudflare resources

```bash
bunx wrangler login
bunx wrangler d1 create storekit-notifications
bunx wrangler queues create storekit-notification-events
```

Paste the D1 `database_id` UUID into `wrangler.jsonc`. Keep `database_name` and the queue name in sync with the bun scripts.

```bash
bun run db:migrate:remote
```

### 4. Optional: Bark secret

Bark URLs look like `https://api.day.app/<key>/...`. The `<key>` segment is `BARK_DEVICE_KEY`. It is **not** the 64-character APNs device token shown in some Bark screens.

```bash
bunx wrangler secret put BARK_DEVICE_KEY
# only if you self-host Bark:
# bunx wrangler secret put BARK_SERVER
```

Skip this and events still land in D1. Bark is skipped with a log line.

### 5. Deploy and health-check

```bash
bun run deploy
curl https://storekit-notifications.<your-subdomain>.workers.dev/health
# {"status":"ok"}
```

`workers.dev` is enough. Apple only needs a public HTTPS URL.

To use your own hostname, uncomment `routes` in `wrangler.jsonc`:

```jsonc
"routes": [
  { "pattern": "apple.example.com", "custom_domain": true }
]
```

Redeploy, then use that host in App Store Connect. Do **not** put Cloudflare Access, an interactive bot challenge, or HTTP basic auth in front of these routes. Apple will not complete a login.

### 6. Point App Store Connect at the Worker

In [App Store Connect](https://appstoreconnect.apple.com):

1. Open the app.
2. Sidebar → **General** → **App Information**.
3. **App Store Server Notifications**.

Production:

```text
https://storekit-notifications.<your-subdomain>.workers.dev/apple/storekit/production
```

Sandbox:

```text
https://storekit-notifications.<your-subdomain>.workers.dev/apple/storekit/sandbox
```

Set **Version 2** on both. If you leave the sandbox URL empty, Apple sends sandbox traffic to the production URL. This Worker still drops unrecorded sandbox messages, but you should set both.

### 7. Prove Apple can reach you

Ask Apple to send a `TEST` notification. This is the only step that needs a `.p8` In-App Purchase key, and only on your laptop:

1. App Store Connect → **Users and Access** → **Integrations** → **In-App Purchase**
2. Create a key, download the `.p8` once, note Key ID and Issuer ID
3. Store the file outside this repo

```bash
export APPLE_BUNDLE_ID="com.example.app"
export APPLE_IAP_KEY_PATH="/absolute/path/to/SubscriptionKey_XXXXXXXXXX.p8"
export APPLE_IAP_KEY_ID="XXXXXXXXXX"
export APPLE_IAP_ISSUER_ID="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

bun run apple:test:production
bun run events:tail
```

You should see the Worker log a recorded `TEST` event. Then:

```bash
bun run events:recent
```

`apple:test:sandbox` hits the sandbox URL. With the default `RECORD_SANDBOX=false` you get a 200 and a log line, not a D1 row. Use the production test, or set `RECORD_SANDBOX=true` while you are wiring this up.

A local Bark test, no Apple involved:

```bash
export BARK_DEVICE_KEY="your-bark-device-key"
export APP_DISPLAY_NAME="My App"
bun run bark:test
```

After that, a real production `SUBSCRIBED` / `DID_RENEW` / `REFUND` is the same path: Apple POST → Queue → D1 → optional Bark.

---

## Configuration

All of these are `vars` in `wrangler.jsonc` except the two secrets.

| Name | Required | Default | Purpose |
| --- | --- | --- | --- |
| `APPLE_BUNDLE_ID` | yes | — | Bundle ID the JWS must match |
| `APPLE_APP_ID` | yes (production) | — | Numeric Apple App ID. Production `SignedDataVerifier` needs it. |
| `APP_DISPLAY_NAME` | no | `My App` | Prefix on Bark titles |
| `BARK_GROUP` | no | `APP_DISPLAY_NAME` | Bark notification group |
| `ALERT_LOCALE` | no | `en` | `en` or `zh-CN` |
| `RECORD_SANDBOX` | no | `false` | Persist sandbox events |
| `BARK_DEVICE_KEY` | no | unset | `wrangler secret`. Without it, no push. |
| `BARK_SERVER` | no | `https://api.day.app` | `wrangler secret` if you self-host Bark |

Do not commit a filled-in `APPLE_APP_ID` or D1 `database_id` to a public fork if you want those private. The values in this repo are placeholders: `com.example.app`, `1234567890`, `YOUR_D1_DATABASE_ID`.

---

## HTTP API

| Method | Path | What happens |
| --- | --- | --- |
| `GET` | `/health` | `{"status":"ok"}` |
| `POST` | `/apple/storekit/production` | Queue the `signedPayload`, then 200 |
| `POST` | `/apple/storekit/sandbox` | 200 immediately if `RECORD_SANDBOX` is not `true`; otherwise same as production |

Request body is Apple's Version 2 envelope:

```json
{ "signedPayload": "<compact-jws>" }
```

| Status | Meaning |
| --- | --- |
| 200 | Accepted, or sandbox ack-and-drop |
| 400 | Missing / non-JWS / oversized `signedPayload` (limit 120,000 characters) |
| 404 | Wrong path or method |
| 503 | Queue send failed. Apple will retry. |

There is no auth header. Authenticity is the JWS, checked against Apple Root CA G2 and G3 in `src/appleRootCAs.generated.ts`.

---

## What gets stored

Table `storekit_notifications`. One row per `notification_uuid`.

| Column | Set when |
| --- | --- |
| `notification_uuid` | Insert. From the unsigned payload, or `sha256:` of the JWS if UUID is missing |
| `environment` | `production` or `sandbox` |
| `signed_payload` | The raw compact JWS. Keep this so you can re-verify later |
| `received_at_ms` | Insert |
| `verify_status` | `pending` → `ok` or `failed` |
| `verify_error` | Only on `failed` |
| `notification_type`, `subtype` | Hint at insert, confirmed after verify |
| `product_id`, `transaction_id`, `original_transaction_id` | After verify |
| `app_account_token` | After verify. Set a UUID in StoreKit if you want to join this row to your user |
| `purchase_date_ms`, `expires_date_ms`, `original_purchase_date_ms` | After verify |
| `offer_type`, `offer_identifier`, `offer_discount_type`, `offer_period` | After verify |
| `storefront`, `storefront_id`, `currency`, `price_milli` | After verify. `price_milli` is Apple's integer thousandths |
| `transaction_reason`, `ownership_type`, `web_order_line_item_id` | After verify |

```sql
SELECT
  verify_status,
  notification_type,
  subtype,
  environment,
  product_id,
  storefront,
  currency,
  price_milli,
  offer_type,
  offer_identifier,
  ownership_type,
  received_at_ms
FROM storekit_notifications
ORDER BY received_at_ms DESC
LIMIT 50;
```

That query is `bun run events:recent`.

---

## Notification types and Bark

Every Version 2 type is stored. Bark fires only for production rows, only once, and only for this set:

| `notificationType` | Bark title (en) |
| --- | --- |
| `SUBSCRIBED` | New subscription / Trial started / Introductory offer / Promotional offer / Offer code redeemed / Win-back offer |
| `DID_RENEW` | Renewed |
| `DID_FAIL_TO_RENEW` | Renewal failed |
| `EXPIRED` | Subscription expired |
| `GRACE_PERIOD_EXPIRED` | Grace period ended |
| `DID_CHANGE_RENEWAL_STATUS` | Renewal status changed |
| `REFUND` | Refund |
| `REFUND_REVERSED` | Refund reversed |
| `REVOKE` | Subscription revoked |
| `OFFER_REDEEMED` | Offer redeemed |
| `TEST` | Apple test notification |

`SUBSCRIBED` titles follow Apple's `offerType`:

| `offerType` | Meaning |
| --- | --- |
| 1 | Introductory offer. `offerDiscountType = FREE_TRIAL` is a free trial |
| 2 | Promotional offer |
| 3 | Offer code |
| 4 | Win-back |

The body includes storefront, currency and price, Family Sharing, transaction reason, subtype, product id, and expiry when Apple sends them.

**Offer codes:** the first successful redemption is usually `SUBSCRIBED` + subtype `INITIAL_BUY` + `offerType = 3`, not `OFFER_REDEEMED`. Apple sends `OFFER_REDEEMED` when a customer with an **active** subscription redeems an offer. Do not listen only for `OFFER_REDEEMED`.

Edit the set in `src/notifyPolicy.ts` (`ownerAlertNotificationTypes`) if you want fewer (or more) pushes.

---

## Sandbox

`RECORD_SANDBOX` defaults to `false`.

Sandbox auto-renewable yearly subscriptions follow Apple's accelerated clock and fire `DID_RENEW` about once an hour. Recording them fills D1 with noise and can spam Bark if you ever turn alerts on for sandbox.

The HTTP handler still returns 200 after a compact-JWS check so Apple stops retrying. The queue consumer also skips sandbox messages if one is enqueued by mistake.

Alerts stay production-only even when sandbox rows are stored.

---

## Day-to-day

```bash
bun run events:tail      # wrangler tail, pretty
bun run events:recent    # last 50 rows in D1
bun run apple:test:sandbox
bun run apple:test:production
bun run bark:test
bun run check            # tsc --noEmit
bun test                 # unit tests
```

Regenerate Apple Root CA bundles if Apple rotates G2/G3:

```bash
./scripts/fetch-apple-root-cas.sh
```

The script downloads from [Apple PKI](https://www.apple.com/certificateauthority/). On some networks that fails; on macOS it falls back to the System Root keychain. Commit the generated `src/appleRootCAs.generated.ts`. The `.cer` files stay gitignored.

---

## Security

- These endpoints must be public. Cloudflare Access, a bot challenge, or basic auth will drop Apple's POSTs.
- The receive path verifies the JWS with Apple Root CA G2 and G3. It does not hold an App Store private key.
- A `.p8` In-App Purchase key is only for `scripts/request-apple-test-notification.mjs`. Never commit it. `*.p8`, `*.p12`, `*.pem`, `*.key`, and `*.cer` are gitignored.
- `BARK_DEVICE_KEY` is a secret, not a wrangler var.
- The Worker does not call OCSP. Apple's library uses `node-fetch` + `response.buffer()` for online checks; that path is unreliable on Workers, and a failed OCSP check after HTTP 200 would leave D1 empty.

---

## Production notes

These are load-bearing. Do not "simplify" them away.

1. **Acknowledge only after the payload is durable.** Verifying in `fetch`, returning 200, then failing later means Apple records SUCCESS and you have nothing. Queue first. This repo inserts the raw row before `SignedDataVerifier` runs.
2. **Turn OCSP off in Workers.** `enableOnlineChecks = false` in `src/index.ts`. See Security above.
3. **`nodejs_compat` + dynamic import.** `jsrsasign` (pulled in by Apple's library) generates random state when the module loads. Workers forbid that at global scope. The verifier is created with `await import(...)` inside the queue handler, never at module top level.
4. **Sandbox yearly renewals are noisy.** Default is ack-and-drop.
5. **Offer-code first purchase is `SUBSCRIBED` + `offerType = 3`.** Not `OFFER_REDEEMED`.
6. **Do not protect this Worker with Cloudflare Access.**
7. **Bark failure must not retry the queue message.** The event is already in D1. Retrying would notify twice.

---

## What this is not

- Not a full [App Store Server API](https://developer.apple.com/documentation/appstoreserverapi) client (history lookup, subscription status, consumption). This repo only receives notifications.
- Not an entitlement server. Store `appAccountToken` in the transaction on device if you want to join D1 rows to your users, then query D1 (or a replica) from your own API.
- Not a multi-tenant console. One Worker, one app.
- Not a RevenueCat replacement dashboard.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Run `bun test` and `bun run check` before a PR. Do not commit real App IDs, D1 UUIDs, Bark keys, or `.p8` files.

---

## License

[MIT](LICENSE)

Apple, App Store, StoreKit, and related marks are trademarks of Apple Inc. This project is not affiliated with Apple.
