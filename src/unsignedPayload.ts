import { Buffer } from "node:buffer";

export interface UnsignedNotificationHint {
  notificationUUID?: string;
  notificationType?: string;
  subtype?: string;
}

export function unsignedNotificationHint(signedPayload: string): UnsignedNotificationHint {
  const encodedPayload = signedPayload.split(".")[1];
  if (!encodedPayload) {
    return {};
  }
  const decoded = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as {
    notificationUUID?: unknown;
    notificationType?: unknown;
    subtype?: unknown;
  };
  return {
    notificationUUID: typeof decoded.notificationUUID === "string" ? decoded.notificationUUID : undefined,
    notificationType: typeof decoded.notificationType === "string" ? decoded.notificationType : undefined,
    subtype: typeof decoded.subtype === "string" ? decoded.subtype : undefined,
  };
}

export async function payloadFallbackId(signedPayload: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(signedPayload));
  const hex = [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}
