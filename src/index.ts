import type {
  JWSTransactionDecodedPayload,
  ResponseBodyV2DecodedPayload,
  SignedDataVerifier,
} from "@apple/app-store-server-library";
import { Buffer } from "node:buffer";

import { sendBarkAlert } from "./bark";
import { appleRootCAs } from "./appleRootCAs.generated";
import {
  alertContextFrom,
  ownerAlertBody,
  ownerAlertTitle,
  processingFailureBody,
  processingFailureTitle,
  shouldAlertOwner,
  type AlertContext,
} from "./notifyPolicy";
import { transactionFieldsFrom } from "./transactionFields";
import { payloadFallbackId, unsignedNotificationHint } from "./unsignedPayload";

const maxSignedPayloadLength = 120_000;

type NotificationEnvironment = "production" | "sandbox";

interface NotificationMessage {
  environment: NotificationEnvironment;
  signedPayload: string;
}

interface Env {
  DB: D1Database;
  NOTIFICATIONS: Queue<NotificationMessage>;
  APPLE_BUNDLE_ID: string;
  APPLE_APP_ID: string;
  APP_DISPLAY_NAME?: string;
  BARK_GROUP?: string;
  ALERT_LOCALE?: string;
  RECORD_SANDBOX?: string;
  BARK_DEVICE_KEY?: string;
  BARK_SERVER?: string;
}

const rootCertificates = appleRootCAs.map(certificate => Buffer.from(certificate));

let productionVerifier: Promise<SignedDataVerifier> | undefined;
let sandboxVerifier: Promise<SignedDataVerifier> | undefined;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const environment = routeEnvironment(url.pathname);

    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ status: "ok" });
    }

    if (!environment || request.method !== "POST") {
      return new Response("Not Found", { status: 404 });
    }

    let signedPayload: string;
    try {
      const body = await request.json<unknown>();
      signedPayload = signedPayloadFrom(body);
    } catch (error) {
      console.warn("Rejected malformed App Store notification", error);
      return new Response("Bad Request", { status: 400 });
    }

    if (environment === "sandbox" && !shouldRecordSandbox(env)) {
      // Acknowledge sandbox so Apple does not retry. Do not queue or persist
      // accelerated sandbox renewals; they are not useful production history.
      console.log("Acknowledged sandbox App Store notification without recording");
      return new Response(null, { status: 200 });
    }

    try {
      await env.NOTIFICATIONS.send({ environment, signedPayload });
      return new Response(null, { status: 200 });
    } catch (error) {
      // Apple retries 4xx/5xx responses. Do not acknowledge an event that
      // could not be durably accepted by Cloudflare Queues.
      console.error("Could not queue App Store notification", error);
      return new Response("Service Unavailable", { status: 503 });
    }
  },

  async queue(batch, env): Promise<void> {
    for (const message of batch.messages) {
      try {
        await processNotification(message.body, env, message.attempts);
        message.ack();
      } catch (error) {
        console.error("Could not process App Store notification", {
          messageID: message.id,
          attempts: message.attempts,
          error,
        });
        if (isPermanentVerificationFailure(error) || message.attempts >= 10) {
          message.ack();
        } else {
          message.retry();
        }
      }
    }
  },
} satisfies ExportedHandler<Env, NotificationMessage>;

function routeEnvironment(pathname: string): NotificationEnvironment | undefined {
  switch (pathname) {
  case "/apple/storekit/production":
    return "production";
  case "/apple/storekit/sandbox":
    return "sandbox";
  default:
    return undefined;
  }
}

function shouldRecordSandbox(env: Env): boolean {
  return env.RECORD_SANDBOX?.trim().toLowerCase() === "true";
}

function signedPayloadFrom(body: unknown): string {
  if (!body || typeof body !== "object") {
    throw new Error("Notification body is not an object");
  }

  const signedPayload = (body as { signedPayload?: unknown }).signedPayload;
  if (typeof signedPayload !== "string" || signedPayload.length === 0) {
    throw new Error("Notification body has no signedPayload");
  }
  if (signedPayload.length > maxSignedPayloadLength) {
    throw new Error("Notification signedPayload exceeds the accepted size");
  }
  const jwsParts = signedPayload.split(".");
  if (jwsParts.length !== 3 || jwsParts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) {
    throw new Error("Notification signedPayload is not a compact JWS");
  }
  return signedPayload;
}

function isPermanentVerificationFailure(error: unknown): boolean {
  // Apple library verification statuses: RETRYABLE_VERIFICATION_FAILURE is 2.
  // Every other explicit verification error is permanent for this payload.
  const status = (error as { status?: unknown } | undefined)?.status;
  return typeof status === "number" && status !== 2;
}

async function processNotification(
  message: NotificationMessage,
  env: Env,
  attempts: number
): Promise<void> {
  if (message.environment === "sandbox" && !shouldRecordSandbox(env)) {
    console.log("Skipped queued sandbox App Store notification");
    return;
  }

  const hint = unsignedNotificationHint(message.signedPayload);
  const notificationUUID = hint.notificationUUID ?? await payloadFallbackId(message.signedPayload);
  await insertRawNotification(env.DB, notificationUUID, message, hint);

  try {
    const verifier = await verifierFor(message.environment, env);
    const notification = await verifier.verifyAndDecodeNotification(message.signedPayload);
    const transaction = await decodedTransaction(notification, verifier);
    const fields = transactionFieldsFrom(transaction);
    const newlyVerified = await markNotificationVerified(
      env.DB,
      notificationUUID,
      notification,
      transaction,
      fields
    );

    console.log("Recorded App Store notification", {
      notificationUUID,
      environment: message.environment,
      notificationType: notification.notificationType,
      subtype: notification.subtype,
      productID: transaction?.productId,
      transactionID: transaction?.transactionId,
      storefront: fields.storefront ?? null,
      currency: fields.currency ?? null,
      priceMilli: fields.priceMilli ?? null,
      offerType: fields.offerType ?? null,
      offerIdentifier: fields.offerIdentifier ?? null,
      newlyVerified,
    });

    if (newlyVerified) {
      await notifyOwner(env, message.environment, notification, transaction);
    }
  } catch (error) {
    const retryable = !isPermanentVerificationFailure(error) && attempts < 10;
    if (retryable) {
      throw error;
    }
    const failed = await markNotificationFailed(env.DB, notificationUUID, error);
    console.error("Kept unverified App Store notification", {
      notificationUUID,
      environment: message.environment,
      attempts,
      status: (error as { status?: unknown } | undefined)?.status,
      error,
    });
    if (failed) {
      await notifyOwnerOfProcessingFailure(env, message.environment, hint, error);
    }
  }
}

async function decodedTransaction(
  notification: ResponseBodyV2DecodedPayload,
  verifier: SignedDataVerifier
): Promise<JWSTransactionDecodedPayload | undefined> {
  const signedTransactionInfo = notification.data?.signedTransactionInfo;
  return signedTransactionInfo
    ? verifier.verifyAndDecodeTransaction(signedTransactionInfo)
    : undefined;
}

async function verifierFor(
  environment: NotificationEnvironment,
  env: Env
): Promise<SignedDataVerifier> {
  if (environment === "production") {
    productionVerifier ??= createVerifier("production", env);
    return productionVerifier;
  }
  sandboxVerifier ??= createVerifier("sandbox", env);
  return sandboxVerifier;
}

async function createVerifier(
  environment: NotificationEnvironment,
  env: Env
): Promise<SignedDataVerifier> {
  // `jsrsasign`, used by Apple's official library, generates random state when
  // the module loads. Workers disallow that work at global scope, so this must
  // remain a dynamic import executed from a request or Queue consumer handler.
  const { Environment, SignedDataVerifier } = await import("@apple/app-store-server-library");
  // Skip OCSP in Workers. node-fetch + response.buffer() used by Apple's
  // library is unreliable here; a failed online check can drop events after
  // HTTP 200, so Apple records SUCCESS and D1 stays empty.
  const enableOnlineChecks = false;
  const bundleID = env.APPLE_BUNDLE_ID?.trim();
  if (!bundleID) {
    throw new Error("APPLE_BUNDLE_ID is not configured");
  }
  if (environment === "production") {
    return new SignedDataVerifier(
      rootCertificates,
      enableOnlineChecks,
      Environment.PRODUCTION,
      bundleID,
      parseAppAppleID(env.APPLE_APP_ID)
    );
  }
  return new SignedDataVerifier(
    rootCertificates,
    enableOnlineChecks,
    Environment.SANDBOX,
    bundleID
  );
}

function parseAppAppleID(value: string | undefined): number {
  const parsed = Number(value?.trim());
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("APPLE_APP_ID must be a positive integer App Store app ID");
  }
  return parsed;
}

async function insertRawNotification(
  db: D1Database,
  notificationUUID: string,
  message: NotificationMessage,
  hint: { notificationType?: string; subtype?: string }
): Promise<void> {
  await db.prepare(
    `INSERT INTO storekit_notifications (
      notification_uuid,
      environment,
      notification_type,
      subtype,
      signed_payload,
      received_at_ms,
      verify_status
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending')
    ON CONFLICT(notification_uuid) DO NOTHING`
  ).bind(
    notificationUUID,
    message.environment,
    hint.notificationType ?? "UNKNOWN",
    hint.subtype ?? null,
    message.signedPayload,
    Date.now()
  ).run();
}

async function markNotificationVerified(
  db: D1Database,
  notificationUUID: string,
  notification: ResponseBodyV2DecodedPayload,
  transaction: JWSTransactionDecodedPayload | undefined,
  fields: ReturnType<typeof transactionFieldsFrom>
): Promise<boolean> {
  const result = await db.prepare(
    `UPDATE storekit_notifications SET
      notification_type = ?,
      subtype = ?,
      product_id = ?,
      transaction_id = ?,
      original_transaction_id = ?,
      app_account_token = ?,
      purchase_date_ms = ?,
      expires_date_ms = ?,
      original_purchase_date_ms = ?,
      offer_type = ?,
      offer_identifier = ?,
      offer_discount_type = ?,
      offer_period = ?,
      storefront = ?,
      storefront_id = ?,
      currency = ?,
      price_milli = ?,
      transaction_reason = ?,
      ownership_type = ?,
      web_order_line_item_id = ?,
      verify_status = 'ok',
      verify_error = NULL
    WHERE notification_uuid = ? AND verify_status != 'ok'`
  ).bind(
    notification.notificationType ?? "UNKNOWN",
    notification.subtype ?? null,
    transaction?.productId ?? null,
    transaction?.transactionId ?? null,
    transaction?.originalTransactionId ?? null,
    transaction?.appAccountToken ?? null,
    transaction?.purchaseDate ?? null,
    transaction?.expiresDate ?? null,
    fields.originalPurchaseDateMs ?? null,
    fields.offerType ?? null,
    fields.offerIdentifier ?? null,
    fields.offerDiscountType ?? null,
    fields.offerPeriod ?? null,
    fields.storefront ?? null,
    fields.storefrontId ?? null,
    fields.currency ?? null,
    fields.priceMilli ?? null,
    fields.transactionReason ?? null,
    fields.ownershipType ?? null,
    fields.webOrderLineItemId ?? null,
    notificationUUID
  ).run();
  return (result.meta.changes ?? 0) > 0;
}

async function markNotificationFailed(
  db: D1Database,
  notificationUUID: string,
  error: unknown
): Promise<boolean> {
  const message = error instanceof Error ? error.message : String(error);
  const status = (error as { status?: unknown } | undefined)?.status;
  const result = await db.prepare(
    `UPDATE storekit_notifications SET
      verify_status = 'failed',
      verify_error = ?
    WHERE notification_uuid = ? AND verify_status != 'ok'`
  ).bind(
    typeof status === "number" ? `${status}: ${message}` : message,
    notificationUUID
  ).run();
  return (result.meta.changes ?? 0) > 0;
}

async function notifyOwner(
  env: Env,
  environment: NotificationEnvironment,
  notification: ResponseBodyV2DecodedPayload,
  transaction: JWSTransactionDecodedPayload | undefined
): Promise<void> {
  const notificationType = notification.notificationType;
  if (!shouldAlertOwner(environment, notificationType)) {
    return;
  }

  const context = alertContextFrom(env);
  try {
    const fields = transactionFieldsFrom(transaction);
    await sendBarkAlert(env, {
      title: ownerAlertTitle(notificationType, fields, context),
      body: ownerAlertBody({
        notificationType,
        subtype: notification.subtype,
        productID: transaction?.productId,
        expiresDateMs: transaction?.expiresDate,
        ...fields,
      }, context),
    });
  } catch (error) {
    // The event is already recorded. Do not fail the Queue message or Apple
    // will retry and the owner can be notified more than once later.
    console.error("Could not send Bark alert", {
      notificationUUID: notification.notificationUUID,
      notificationType,
      error,
    });
  }
}

async function notifyOwnerOfProcessingFailure(
  env: Env,
  environment: NotificationEnvironment,
  hint: { notificationType?: string; subtype?: string },
  error: unknown
): Promise<void> {
  if (environment !== "production") {
    return;
  }
  const context: AlertContext = alertContextFrom(env);
  try {
    await sendBarkAlert(env, {
      title: processingFailureTitle(context),
      body: processingFailureBody({
        notificationType: hint.notificationType,
        subtype: hint.subtype,
        errorStatus: (error as { status?: unknown } | undefined)?.status,
        errorMessage: error instanceof Error ? error.message : String(error),
      }, context),
    });
  } catch (alertError) {
    console.error("Could not send Bark processing-failure alert", alertError);
  }
}
