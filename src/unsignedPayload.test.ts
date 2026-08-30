import { expect, test } from "bun:test";

import { payloadFallbackId, unsignedNotificationHint } from "./unsignedPayload";

function compactJws(payload: object): string {
  const header = Buffer.from(JSON.stringify({ alg: "ES256" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature`;
}

test("unsigned hint reads notificationUUID before verification", () => {
  const signedPayload = compactJws({
    notificationUUID: "abc-123",
    notificationType: "SUBSCRIBED",
    subtype: "INITIAL_BUY",
  });
  expect(unsignedNotificationHint(signedPayload)).toEqual({
    notificationUUID: "abc-123",
    notificationType: "SUBSCRIBED",
    subtype: "INITIAL_BUY",
  });
});

test("payloadFallbackId is a stable sha256 prefix when UUID is missing", async () => {
  const signedPayload = compactJws({ notificationType: "TEST" });
  const first = await payloadFallbackId(signedPayload);
  const second = await payloadFallbackId(signedPayload);
  expect(first).toBe(second);
  expect(first).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(unsignedNotificationHint(signedPayload).notificationUUID).toBeUndefined();
});
