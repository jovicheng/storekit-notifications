<div align="center">

# storekit-notifications

自己部署的 [App Store Server Notifications V2](https://developer.apple.com/documentation/appstoreservernotifications)。<br />
Cloudflare Worker + D1。可选 [Bark](https://github.com/Finb/Bark) 推到手机。不经过 RevenueCat。

[English](README.md) · [简体中文](README.zh-CN.md)

[![CI](https://github.com/jovicheng/storekit-notifications/actions/workflows/ci.yml/badge.svg)](https://github.com/jovicheng/storekit-notifications/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Bun](https://img.shields.io/badge/Bun-1-FBF0DF?logo=bun&logoColor=black)](https://bun.sh)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

</div>

用户订阅、续费、退款、兑换优惠码时，Apple 会把一条签过名的 JWS POST 到你的服务器。这个 Worker 用公开的 Apple Root CA 验签，把事件写入你自己的 D1，需要的话再推到 Bark。接收这条链路**不需要** App Store Server API 的 `.p8` 私钥。

用 Cursor、Claude Code、Codex 这类 Agent 部署？复制[这段 prompt](#给-ai-agent-用)。

---

## 为什么要有这个仓库

StoreKit 2 已经能在设备上完成购买。购买之后发生的事仍然在 Apple 的服务器上：

- 年订阅到期后续上了
- 扣款失败，过几天又扣上了
- 用户找 Apple 客服退了款
- 有人兑了优惠码
- 家庭共享把权限给出去或收回来

Apple 如果不能 POST 到一个你控制的 URL，这些事你的后端就收不到。

常见做法：

| | 这个仓库 | RevenueCat / Adapty | 自己挂一台 Node/Go |
| --- | --- | --- | --- |
| 事件存在哪 | 你的 [D1](https://developers.cloudflare.com/d1/) | 他们的云 | 你的数据库 |
| 独立开发者体量下的成本 | [Workers 免费档](https://developers.cloudflare.com/workers/platform/pricing/) 够用 | 抽成，或按席位 | VPS + 自己值班 |
| 接收时要不要 `.p8` | 不要 | 走他们的 SDK | 多数要 |
| 推到手机 | 可选 Bark | 他们的后台 / Slack | 自己写 |
| 图表、受众分析 | `wrangler d1` / SQL | 完整产品 | 自己写 |

你要他们的后台、图表和 SDK，用 RevenueCat 更合适。你只想把 Apple 的 payload 留在自己数据库里、不想再加一层厂商，用这个。

---

## 它做什么

- 生产和沙盒用两条 URL，收 Version 2 通知
- 只有 payload 进了 [Cloudflare Queue](https://developers.cloudflare.com/queues/) 才给 Apple 回 200；入队失败回 503，让 Apple 重试
- 先把原始 JWS 插入 D1（`verify_status = pending`），再用 [`@apple/app-store-server-library`](https://github.com/apple/app-store-server-library-node) 验签
- 按 `notificationUUID` 去重，Apple 重试和 Queue 重试都不会写成两行
- 记下商品、价格、店面、优惠类型、家庭共享、`appAccountToken`
- 一条 **production** 记录第一次变成 `ok` 时，可选推 Bark
- 默认丢掉沙盒年订阅的噪音（加速时钟下大约一小时一条 `DID_RENEW`）

它不是权益查询接口，不是 Get Transaction History，也不是多租户后台。一个 Worker 对应一个 App，你自己部署。

---

## 工作方式

Apple 遇到 HTTP 4xx/5xx 会重试，2xx 当成成功。如果在 `fetch` 里验签、回了 200 再崩掉，Apple 记的是 SUCCESS，你这边什么都没有。所以这个 Worker 先把 payload 落到可靠存储，再验签。

```mermaid
sequenceDiagram
    autonumber
    participant Apple
    participant Worker
    participant Queue
    participant D1
    participant Bark

    Apple->>Worker: POST { signedPayload }
    Worker->>Worker: 不是 JWS / 过大 → 400
    alt sandbox 且 RECORD_SANDBOX 不是 true
        Worker-->>Apple: 200（只确认，不入队）
    else production，或打开了沙盒入库
        Worker->>Queue: send
        Queue-->>Worker: 已入队
        Worker-->>Apple: 200
        Queue->>D1: INSERT pending ON CONFLICT DO NOTHING
        Queue->>Queue: SignedDataVerifier（离线，不开 OCSP）
        Queue->>D1: UPDATE 交易字段，verify_status = ok
        opt production、第一次变成 ok、在提醒名单里
            Queue->>Bark: 推给开发者
        end
    end
```

1. HTTP：只做 compact JWS 检查。生产环境入队后回 200。入队失败回 503。
2. Queue consumer：先不验签，读出 `notificationUUID`，插入原始行，再验签，再 UPDATE。
3. Bark 只在这次 UPDATE 真的把行翻成 `ok` 时发。之后的重试不会再推。
4. Bark 自己失败的话，事件已经在 D1 里了。consumer 打日志然后 ack，避免 Queue 重试导致连推两次。

---

## 给 AI Agent 用

把下面整段贴进 Cursor、Claude Code、Codex、Windsurf，或任何能跑终端的 Agent。它应该克隆这个仓库、填 `wrangler.jsonc`、建 D1 和队列、部署，然后把 App Store Connect 的两条 URL 交给你。Cloudflare 登录和 App Store Connect 仍要你自己在浏览器里完成。

```text
你在为我的 iOS App 部署 storekit-notifications。

仓库：https://github.com/jovicheng/storekit-notifications
任务：在 Cloudflare 上部署一个自托管的 App Store Server Notifications V2 接收端。

这是什么
- Cloudflare Worker + Queue + D1。
- Apple 把签过名的 JWS POST 到我的 URL。Worker 把事件写入我的 D1。
- 可选：production 行第一次验签成功后，用 Bark 推到我手机。
- 不是 RevenueCat，不是权益服务，也不是 App Store Server API（交易历史 / 订阅状态 / consumption）。
- 一个 Worker 对应一个 App。不要改写成 Express、Hono、AWS，或做成多租户 SaaS。

工具
- 只用 Bun 1.2+。不要用 npm、npx、yarn、pnpm、tsx。
- wrangler 用 `bunx wrangler` 和 `bun run`。
- 测试：`bun test`。类型检查：`bun run check`。

先问我，不要自己编
- APPLE_BUNDLE_ID（例如 com.example.app）
- APPLE_APP_ID（App Store Connect → App 信息里的数字 Apple ID）
- APP_DISPLAY_NAME 和 ALERT_LOCALE（`en` 或 `zh-CN`）
- 要不要 Bark；要的话还要 Bark device key
- Cloudflare 是否已经登录
- 可选的自定义域名

步骤
1. 如果当前目录不是这个仓库，先克隆：
   git clone https://github.com/jovicheng/storekit-notifications.git
   cd storekit-notifications
2. bun install && bun test
3. 需要的话从 wrangler.example.jsonc 拷一份。在 wrangler.jsonc 里填 APPLE_BUNDLE_ID、APPLE_APP_ID、APP_DISPLAY_NAME、ALERT_LOCALE。database_id 在 D1 建好之前保持 YOUR_D1_DATABASE_ID。
4. bunx wrangler login
   我在浏览器里完成登录。
5. bunx wrangler d1 create storekit-notifications
   bunx wrangler queues create storekit-notification-events
   把打印出来的 D1 UUID 贴进 wrangler.jsonc 的 database_id。database_name 和队列名要跟 package.json 里的 scripts 一致。
6. bun run db:migrate:remote
7. 如果我要 Bark：
   bunx wrangler secret put BARK_DEVICE_KEY
   这个 key 是 https://api.day.app/<key>/... 里的那一段，不是 64 位 APNs token。自建 Bark 还要设 BARK_SERVER。
8. bun run deploy
9. curl https://storekit-notifications.<子域>.workers.dev/health
   必须返回 {"status":"ok"}。
10. 把下面两条 URL 给我，App Store Connect 里两边都选版本 2：
    生产：https://storekit-notifications.<子域>.workers.dev/apple/storekit/production
    沙盒：https://storekit-notifications.<子域>.workers.dev/apple/storekit/sandbox
    路径：对应 App → App 信息 → App Store 服务器通知。
11. 可选验证：我提供放在这个 git 树外面的 .p8（In-App Purchase 密钥），以及 Key ID、Issuer ID。
    bun run apple:test:production
    bun run events:recent
    默认 RECORD_SANDBOX=false 时，沙盒 TEST 回 200，不写入 D1。

硬性规则，不要为了「简化」拆掉
- 只有 payload 入队之后才能给 Apple 回 200；入队失败回 503。禁止在 fetch 里验签、回 200、然后再落库。
- 先插入原始 JWS（verify_status = pending），再跑 SignedDataVerifier。
- 保持 enableOnlineChecks = false。OCSP 走 node-fetch + response.buffer()，在 Workers 上不安全。
- 保持 compatibility_flags: ["nodejs_compat"]。Apple 的 verifier 必须在 queue handler 里 await import(...)，不能写在模块顶上（jsrsasign 加载时会改状态）。
- 这些路由前面不要挂 Cloudflare Access、人机验证、或 HTTP basic auth。Apple 过不了登录。
- RECORD_SANDBOX 默认 "false"。沙盒年订阅大约一小时一条 DID_RENEW。
- 兑换码首次兑成功，常见是 SUBSCRIBED + subtype INITIAL_BUY + offerType 3，不是 OFFER_REDEEMED。
- Bark 失败时 ack 这条 queue 消息。行已经在 D1。重试会推两次。
- 不要提交 .p8 / .p12 / .pem / .key / .cer、BARK_DEVICE_KEY、.dev.vars、生产 D1 UUID、真实 APPLE_APP_ID。不要生成 package-lock.json。

完成标准
- bun test 通过
- GET /health 返回 {"status":"ok"}
- 我拿到生产和沙盒两条 URL，可以贴进 App Store Connect
```

不用 Agent 的话，按下面手动部署。

---

## 部署

Cloudflare 和 App Store Connect 都开着的话，大约十五分钟。

### 前置

- 一个 [Cloudflare](https://dash.cloudflare.com/sign-up) 账号。Workers 免费档包含 Queue（每天 1 万次操作）和 D1。验签跑在 queue consumer 里；如果撞上免费档 10 ms CPU 上限，换成 [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/)（$5/月）即可。
- [App Store Connect](https://appstoreconnect.apple.com) 里有带自动续期订阅的 App
- [Bun](https://bun.sh) 1.2+
- 可选：[Bark](https://github.com/Finb/Bark)
- 可选：In-App Purchase 密钥（`.p8`），只用来让 Apple 发一条 TEST。不要放进这个 git 树。`*.p8` 已在 gitignore。

### 1. 克隆、安装

```bash
git clone https://github.com/jovicheng/storekit-notifications.git
cd storekit-notifications
bun install
bun test
```

### 2. 在 `wrangler.jsonc` 里填 App 身份

可以从 `wrangler.example.jsonc` 拷一份再改：

| 字段 | 从哪来 |
| --- | --- |
| `APPLE_BUNDLE_ID` | Xcode，或 App Store Connect → App 信息 → Bundle ID。例如 `com.example.app` |
| `APPLE_APP_ID` | App Store Connect → App 信息 → **Apple ID**（那串数字）。生产环境验签必须有它。 |
| `APP_DISPLAY_NAME` | Bark 标题前缀。默认 `My App`。 |
| `ALERT_LOCALE` | `en`（默认）或 `zh-CN`。 |
| `RECORD_SANDBOX` | `"false"`（默认）。只有你真要沙盒历史时才改成 `"true"`。 |

`database_id` 先留着占位，下一步再填。

### 3. 建 Cloudflare 资源

```bash
bunx wrangler login
bunx wrangler d1 create storekit-notifications
bunx wrangler queues create storekit-notification-events
```

把 D1 打印出来的 `database_id` UUID 贴进 `wrangler.jsonc`。`database_name` 和队列名要跟 bun scripts 一致。

```bash
bun run db:migrate:remote
```

### 4. 可选：Bark

Bark 的 URL 是 `https://api.day.app/<key>/...`。`<key>` 这一段才是 `BARK_DEVICE_KEY`。**不是** Bark 界面里有时会看到的 64 位 APNs device token。

```bash
bunx wrangler secret put BARK_DEVICE_KEY
# 自建 Bark 才需要：
# bunx wrangler secret put BARK_SERVER
```

不配也可以。事件照样进 D1，Bark 会跳过并打一条日志。

### 5. 部署，先打 health

```bash
bun run deploy
curl https://storekit-notifications.<你的子域>.workers.dev/health
# {"status":"ok"}
```

`workers.dev` 就够。Apple 只要一个公网 HTTPS。

要用自己的域名，把 `wrangler.jsonc` 里的 `routes` 打开：

```jsonc
"routes": [
  { "pattern": "apple.example.com", "custom_domain": true }
]
```

重新部署，再把这个 host 填进 App Store Connect。这些路由前面不要挂 Cloudflare Access、交互式人机验证、或 HTTP basic auth。Apple 的机器过不了登录。

### 6. 在 App Store Connect 填 URL

打开 [App Store Connect](https://appstoreconnect.apple.com)：

1. 进入对应 App。
2. 左侧 **App 信息**（General → App Information）。
3. **App Store 服务器通知**（App Store Server Notifications）。

生产：

```text
https://storekit-notifications.<你的子域>.workers.dev/apple/storekit/production
```

沙盒：

```text
https://storekit-notifications.<你的子域>.workers.dev/apple/storekit/sandbox
```

两边都选 **版本 2**。沙盒 URL 留空的话，Apple 会把沙盒流量打到生产 URL。这个 Worker 仍会丢掉未入库的沙盒消息，但两条都填更干净。

### 7. 确认 Apple 打得进来

让 Apple 发一条 `TEST`。这一步才需要 `.p8`，而且只在你自己电脑上用：

1. App Store Connect → **用户和访问** → **集成** → **App 内购买**
2. 新建密钥，`.p8` 只能下载一次，记下 Key ID 和 Issuer ID
3. 文件放在这个仓库外面

```bash
export APPLE_BUNDLE_ID="com.example.app"
export APPLE_IAP_KEY_PATH="/绝对路径/SubscriptionKey_XXXXXXXXXX.p8"
export APPLE_IAP_KEY_ID="XXXXXXXXXX"
export APPLE_IAP_ISSUER_ID="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

bun run apple:test:production
bun run events:tail
```

日志里应出现一条已入库的 `TEST`。然后再看库：

```bash
bun run events:recent
```

`apple:test:sandbox` 打的是沙盒 URL。默认 `RECORD_SANDBOX=false` 时你只会看到 200 和一行日志，没有 D1 记录。接线阶段用生产 TEST，或者临时把 `RECORD_SANDBOX` 设成 `true`。

只测 Bark、不经过 Apple：

```bash
export BARK_DEVICE_KEY="your-bark-device-key"
export APP_DISPLAY_NAME="示例 App"
export ALERT_LOCALE="zh-CN"
bun run bark:test
```

之后真正的生产 `SUBSCRIBED` / `DID_RENEW` / `REFUND` 走同一条路：Apple POST → Queue → D1 → 可选 Bark。

---

## 配置

除两个 secret 外，都写在 `wrangler.jsonc` 的 `vars` 里。

| 名称 | 必填 | 默认 | 用途 |
| --- | --- | --- | --- |
| `APPLE_BUNDLE_ID` | 是 | — | JWS 必须对上的 Bundle ID |
| `APPLE_APP_ID` | 生产环境是 | — | 数字 Apple App ID。生产 `SignedDataVerifier` 要它。 |
| `APP_DISPLAY_NAME` | 否 | `My App` | Bark 标题前缀 |
| `BARK_GROUP` | 否 | `APP_DISPLAY_NAME` | Bark 分组 |
| `ALERT_LOCALE` | 否 | `en` | `en` 或 `zh-CN` |
| `RECORD_SANDBOX` | 否 | `false` | 是否把沙盒事件写入 D1 |
| `BARK_DEVICE_KEY` | 否 | 未设置 | `wrangler secret`。不配就不推。 |
| `BARK_SERVER` | 否 | `https://api.day.app` | 自建 Bark 时用 `wrangler secret` |

公开 fork 里不要提交真实的 App ID 或 D1 `database_id`。这个仓库里的是占位：`com.example.app`、`1234567890`、`YOUR_D1_DATABASE_ID`。

---

## HTTP 接口

| 方法 | 路径 | 行为 |
| --- | --- | --- |
| `GET` | `/health` | `{"status":"ok"}` |
| `POST` | `/apple/storekit/production` | `signedPayload` 入队，然后 200 |
| `POST` | `/apple/storekit/sandbox` | `RECORD_SANDBOX` 不是 `true` 时直接 200；否则和生产一样 |

请求体是 Apple 的 Version 2 信封：

```json
{ "signedPayload": "<compact-jws>" }
```

| 状态码 | 含义 |
| --- | --- |
| 200 | 已接受，或沙盒确认但不入库 |
| 400 | 没有 / 不是 JWS / `signedPayload` 过大（上限 120,000 字符） |
| 404 | 路径或方法不对 |
| 503 | 入队失败。Apple 会重试。 |

没有 auth header。真实性来自 JWS，对照 `src/appleRootCAs.generated.ts` 里的 Apple Root CA G2 / G3。

---

## 存了什么

表名 `storekit_notifications`。一行对应一个 `notification_uuid`。

| 列 | 何时写入 |
| --- | --- |
| `notification_uuid` | 插入时。从尚未验签的 payload 里读；没有 UUID 就用 JWS 的 `sha256:` |
| `environment` | `production` 或 `sandbox` |
| `signed_payload` | 原始 compact JWS。留着以后可以再验 |
| `received_at_ms` | 插入时 |
| `verify_status` | `pending` → `ok` 或 `failed` |
| `verify_error` | 只在 `failed` 时有 |
| `notification_type`、`subtype` | 插入时先写 hint，验签后再确认 |
| `product_id`、`transaction_id`、`original_transaction_id` | 验签后 |
| `app_account_token` | 验签后。设备上在 StoreKit 里设了 UUID，就可以拿这列对上你的用户 |
| `purchase_date_ms`、`expires_date_ms`、`original_purchase_date_ms` | 验签后 |
| `offer_type`、`offer_identifier`、`offer_discount_type`、`offer_period` | 验签后 |
| `storefront`、`storefront_id`、`currency`、`price_milli` | 验签后。`price_milli` 是 Apple 的千分之一整数价格 |
| `transaction_reason`、`ownership_type`、`web_order_line_item_id` | 验签后 |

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

这条就是 `bun run events:recent`。

---

## 通知类型和 Bark

Version 2 的类型都会入库。Bark 只对 production、只发一次，并且只覆盖下面这些：

| `notificationType` | Bark 标题（zh-CN） |
| --- | --- |
| `SUBSCRIBED` | 新订阅 / 试用开通 / 介绍优惠 / 促销开通 / 兑换优惠码 / 赢回优惠 |
| `DID_RENEW` | 续费成功 |
| `DID_FAIL_TO_RENEW` | 续费失败 |
| `EXPIRED` | 订阅过期 |
| `GRACE_PERIOD_EXPIRED` | 宽限期结束 |
| `DID_CHANGE_RENEWAL_STATUS` | 续费状态变更 |
| `REFUND` | 退款 |
| `REFUND_REVERSED` | 退款撤销 |
| `REVOKE` | 订阅撤销 |
| `OFFER_REDEEMED` | 兑换优惠 |
| `TEST` | Apple 测试通知 |

`SUBSCRIBED` 的标题跟 Apple 的 `offerType` 走：

| `offerType` | 含义 |
| --- | --- |
| 1 | 介绍优惠。`offerDiscountType = FREE_TRIAL` 是免费试用 |
| 2 | 促销优惠 |
| 3 | 兑换码 |
| 4 | 赢回优惠 |

正文在 Apple 有给的情况下会带店面、货币和价格、家庭共享、交易原因、subtype、商品 id、到期时间。

**兑换码：** 第一次兑成功，常见形态是 `SUBSCRIBED` + subtype `INITIAL_BUY` + `offerType = 3`，不是 `OFFER_REDEEMED`。Apple 只在**已经有有效订阅**的用户再兑优惠时发 `OFFER_REDEEMED`。不要只监听 `OFFER_REDEEMED`。

要少推或多推，改 `src/notifyPolicy.ts` 里的 `ownerAlertNotificationTypes`。

---

## 沙盒

`RECORD_SANDBOX` 默认 `false`。

沙盒里的自动续期年订阅走 Apple 的加速时钟，大约一小时一条 `DID_RENEW`。写进 D1 会变成噪音；万一以后给沙盒也开了 Bark，还会刷屏。

HTTP 仍然在 compact JWS 检查后回 200，避免 Apple 不停重试。万一有沙盒消息被入队了，consumer 也会跳过。

即使沙盒行进了库，Bark 也只推 production。

---

## 日常

```bash
bun run events:tail      # wrangler tail
bun run events:recent    # D1 最近 50 条
bun run apple:test:sandbox
bun run apple:test:production
bun run bark:test
bun run check            # tsc --noEmit
bun test                 # 单测
```

Apple 轮换 Root CA G2/G3 时重新生成：

```bash
./scripts/fetch-apple-root-cas.sh
```

脚本从 [Apple PKI](https://www.apple.com/certificateauthority/) 拉证书。有的网络下不下来，macOS 会退回到系统根证书钥匙串。提交生成的 `src/appleRootCAs.generated.ts` 即可。`.cer` 文件在 gitignore 里。

---

## 安全

- 这些接口必须公开。Cloudflare Access、人机验证、basic auth 会把 Apple 的 POST 挡掉。
- 接收链路用 Apple Root CA G2 / G3 验 JWS，不持有 App Store 私钥。
- `.p8` 只给 `scripts/request-apple-test-notification.mjs` 用。不要提交。`*.p8`、`*.p12`、`*.pem`、`*.key`、`*.cer` 都在 gitignore。
- `BARK_DEVICE_KEY` 是 secret，不是 wrangler var。
- Worker 里不开 OCSP。Apple 的库走 `node-fetch` + `response.buffer()` 做在线检查，在 Workers 上不稳定；HTTP 已经 200 之后 OCSP 再失败，D1 就会是空的。

---

## 上线后不要改掉的几点

这些是承重结构，不要为了「简化」拆掉。

1. **先落到可靠存储，再给 Apple 回 200。** 在 `fetch` 里验签、回 200、然后再失败，Apple 记 SUCCESS，你这边没有事件。先入队。这个仓库在跑 `SignedDataVerifier` 之前就会插入原始行。
2. **Workers 上关掉 OCSP。** `src/index.ts` 里 `enableOnlineChecks = false`。原因见上一节。
3. **`nodejs_compat` + 动态 import。** Apple 库带进来的 `jsrsasign` 在模块加载时会生成随机状态。Workers 禁止在全局作用域做这件事。verifier 必须在 queue handler 里 `await import(...)`，不能写在文件顶上。
4. **沙盒年订阅很吵。** 默认确认但不入库。
5. **兑换码首次购买是 `SUBSCRIBED` + `offerType = 3`。** 不是 `OFFER_REDEEMED`。
6. **不要用 Cloudflare Access 挡住这个 Worker。**
7. **Bark 失败不要让 Queue 消息重试。** 事件已经在 D1。重试会推两次。

---

## 它不是什么

- 不是完整的 [App Store Server API](https://developer.apple.com/documentation/appstoreserverapi) 客户端（交易历史、订阅状态、consumption）。这个仓库只收通知。
- 不是权益服务。设备上在交易里带上 `appAccountToken`，就可以把 D1 行对上你的用户，再从你自己的 API 去查。
- 不是多租户后台。一个 Worker 一个 App。
- 不是 RevenueCat 那种仪表盘。

---

## 参与

见 [CONTRIBUTING.md](CONTRIBUTING.md)。提 PR 前跑 `bun test` 和 `bun run check`。不要提交真实 App ID、D1 UUID、Bark key、或 `.p8`。

---

## License

[MIT](LICENSE)

Apple、App Store、StoreKit 及相关标识是 Apple Inc. 的商标。本项目与 Apple 无关联。
