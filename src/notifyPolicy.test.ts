import assert from "node:assert/strict";
import { test } from "node:test";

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
  assert.equal(shouldAlertOwner("production", "SUBSCRIBED"), true);
  assert.equal(shouldAlertOwner("sandbox", "SUBSCRIBED"), false);
  assert.equal(shouldAlertOwner("production", "CONSUMPTION_REQUEST"), false);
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
    assert.equal(ownerAlertNotificationTypes.has(type), true);
  }
});

test("SUBSCRIBED titles distinguish paid start, trial, promo, offer code, and win-back", () => {
  assert.equal(ownerAlertTitle("SUBSCRIBED", {}, en), "My App · New subscription");
  assert.equal(
    ownerAlertTitle("SUBSCRIBED", { offerType: 1, offerDiscountType: "FREE_TRIAL" }, en),
    "My App · Trial started"
  );
  assert.equal(
    ownerAlertTitle("SUBSCRIBED", { offerType: 1 }, en),
    "My App · Introductory offer"
  );
  assert.equal(
    ownerAlertTitle("SUBSCRIBED", { offerType: 2 }, en),
    "My App · Promotional offer"
  );
  assert.equal(
    ownerAlertTitle("SUBSCRIBED", { offerType: 3 }, en),
    "My App · Offer code redeemed"
  );
  assert.equal(
    ownerAlertTitle("SUBSCRIBED", { offerType: 4 }, en),
    "My App · Win-back offer"
  );
});

test("zh-CN titles prefix the app display name", () => {
  assert.equal(ownerAlertTitle("SUBSCRIBED", {}, zh), "示例 App · 新订阅");
  assert.equal(
    ownerAlertTitle("SUBSCRIBED", { offerType: 1, offerDiscountType: "FREE_TRIAL" }, zh),
    "示例 App · 试用开通"
  );
  assert.equal(ownerAlertTitle("SUBSCRIBED", { offerType: 3 }, zh), "示例 App · 兑换优惠码");
  assert.equal(ownerAlertTitle("DID_RENEW", {}, zh), "示例 App · 续费成功");
  assert.equal(processingFailureTitle(zh), "示例 App · 通知处理失败");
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
  assert.equal(title, "My App · Offer code redeemed");
  assert.match(body, /Offer code SPRING/);
  assert.match(body, /INITIAL_BUY/);
  assert.notEqual(title, ownerAlertTitle("OFFER_REDEEMED", {}, en));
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
  assert.match(body, /Paid start/);
  assert.match(body, /United States/);
  assert.match(body, /USD 9\.99/);
  assert.match(body, /Family Sharing/);
  assert.match(body, /Purchase/);
  assert.match(body, /pro\.yearly/);
  assert.match(body, /Expires /);
});

test("offerSummary covers Apple offerType values", () => {
  assert.equal(
    offerSummary({ offerType: 1, offerDiscountType: "FREE_TRIAL" }, "en"),
    "Introductory offer / trial"
  );
  assert.equal(offerSummary({ offerType: 2, offerIdentifier: "SUMMER" }, "zh-CN"), "促销优惠 SUMMER");
  assert.equal(offerSummary({ offerType: 3 }, "en"), "Offer code");
  assert.equal(offerSummary({ offerType: 4, offerIdentifier: "BACK" }, "en"), "Win-back offer BACK");
});

test("processing failure body keeps the stored-but-unverified warning", () => {
  assert.equal(
    processingFailureBody({ errorMessage: "" }, en),
    "The App Store notification was stored, but verification failed."
  );
  assert.match(
    processingFailureBody({
      notificationType: "SUBSCRIBED",
      errorStatus: 1,
      errorMessage: "invalid",
    }, en),
    /status 1/
  );
});
