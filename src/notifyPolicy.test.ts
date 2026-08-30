import { expect, test } from "bun:test";

import {
  offerSummary,
  ownerAlertBody,
  ownerAlertTitle,
  ownerAlertNotificationTypes,
  processingFailureBody,
  processingFailureTitle,
  shouldAlertOwner,
  type AlertContext,
} from "./notifyPolicy";

const en: AlertContext = { locale: "en", appDisplayName: "My App" };
const zh: AlertContext = { locale: "zh-CN", appDisplayName: "示例 App" };

test("alerts only production events on the default type list", () => {
  expect(shouldAlertOwner("production", "SUBSCRIBED")).toBe(true);
  expect(shouldAlertOwner("sandbox", "SUBSCRIBED")).toBe(false);
  expect(shouldAlertOwner("production", "CONSUMPTION_REQUEST")).toBe(false);
  for (const type of [
    "SUBSCRIBED",
    "DID_RENEW",
    "DID_FAIL_TO_RENEW",
    "EXPIRED",
    "GRACE_PERIOD_EXPIRED",
    "DID_CHANGE_RENEWAL_STATUS",
    "REFUND",
    "REFUND_REVERSED",
    "REVOKE",
    "OFFER_REDEEMED",
    "TEST",
  ]) {
    expect(ownerAlertNotificationTypes.has(type)).toBe(true);
  }
});

test("SUBSCRIBED titles distinguish paid start, trial, promo, offer code, and win-back", () => {
  expect(ownerAlertTitle("SUBSCRIBED", {}, en)).toBe("My App · New subscription");
  expect(
    ownerAlertTitle("SUBSCRIBED", { offerType: 1, offerDiscountType: "FREE_TRIAL" }, en),
  ).toBe("My App · Trial started");
  expect(ownerAlertTitle("SUBSCRIBED", { offerType: 1 }, en)).toBe(
    "My App · Introductory offer",
  );
  expect(ownerAlertTitle("SUBSCRIBED", { offerType: 2 }, en)).toBe(
    "My App · Promotional offer",
  );
  expect(ownerAlertTitle("SUBSCRIBED", { offerType: 3 }, en)).toBe(
    "My App · Offer code redeemed",
  );
  expect(ownerAlertTitle("SUBSCRIBED", { offerType: 4 }, en)).toBe(
    "My App · Win-back offer",
  );
});

test("zh-CN titles prefix the app display name", () => {
  expect(ownerAlertTitle("SUBSCRIBED", {}, zh)).toBe("示例 App · 新订阅");
  expect(
    ownerAlertTitle("SUBSCRIBED", { offerType: 1, offerDiscountType: "FREE_TRIAL" }, zh),
  ).toBe("示例 App · 试用开通");
  expect(ownerAlertTitle("SUBSCRIBED", { offerType: 3 }, zh)).toBe(
    "示例 App · 兑换优惠码",
  );
  expect(ownerAlertTitle("DID_RENEW", {}, zh)).toBe("示例 App · 续费成功");
  expect(processingFailureTitle(zh)).toBe("示例 App · 通知处理失败");
});

test("first offer-code purchase is SUBSCRIBED with offerType 3, not only OFFER_REDEEMED", () => {
  const title = ownerAlertTitle("SUBSCRIBED", { offerType: 3, offerIdentifier: "SPRING" }, en);
  const body = ownerAlertBody({
    notificationType: "SUBSCRIBED",
    subtype: "INITIAL_BUY",
    offerType: 3,
    offerIdentifier: "SPRING",
    storefront: "USA",
    currency: "USD",
    priceMilli: 0,
  }, en);
  expect(title).toBe("My App · Offer code redeemed");
  expect(body).toMatch(/Offer code SPRING/);
  expect(body).toMatch(/INITIAL_BUY/);
  expect(title).not.toBe(ownerAlertTitle("OFFER_REDEEMED", {}, en));
});

test("alert body includes store, price, family sharing, and expiry", () => {
  const body = ownerAlertBody({
    notificationType: "SUBSCRIBED",
    storefront: "USA",
    currency: "USD",
    priceMilli: 9990,
    ownershipType: "FAMILY_SHARED",
    transactionReason: "PURCHASE",
    productID: "pro.yearly",
    expiresDateMs: Date.UTC(2026, 7, 31, 12, 0, 0),
  }, en);
  expect(body).toMatch(/Paid start/);
  expect(body).toMatch(/United States/);
  expect(body).toMatch(/USD 9\.99/);
  expect(body).toMatch(/Family Sharing/);
  expect(body).toMatch(/Purchase/);
  expect(body).toMatch(/pro\.yearly/);
  expect(body).toMatch(/Expires /);
});

test("offerSummary covers Apple offerType values", () => {
  expect(offerSummary({ offerType: 1, offerDiscountType: "FREE_TRIAL" }, "en")).toBe(
    "Introductory offer / trial",
  );
  expect(offerSummary({ offerType: 2, offerIdentifier: "SUMMER" }, "zh-CN")).toBe(
    "促销优惠 SUMMER",
  );
  expect(offerSummary({ offerType: 3 }, "en")).toBe("Offer code");
  expect(offerSummary({ offerType: 4, offerIdentifier: "BACK" }, "en")).toBe(
    "Win-back offer BACK",
  );
});

test("processing failure body keeps the stored-but-unverified warning", () => {
  expect(processingFailureBody({ errorMessage: "" }, en)).toBe(
    "The App Store notification was stored, but verification failed.",
  );
  expect(
    processingFailureBody({
      notificationType: "SUBSCRIBED",
      errorStatus: 1,
      errorMessage: "invalid",
    }, en),
  ).toMatch(/status 1/);
});
