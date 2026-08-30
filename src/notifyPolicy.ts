import { storefrontLabel } from "./storefronts";
import {
  formatPrice,
  ownershipLabel,
  transactionReasonLabel,
  type TransactionFields,
} from "./transactionFields";

export type AlertLocale = "en" | "zh-CN";

export interface AlertContext {
  locale: AlertLocale;
  appDisplayName: string;
}

export type OfferFields = Pick<
  TransactionFields,
  "offerType" | "offerIdentifier" | "offerDiscountType"
>;

export const ownerAlertNotificationTypes = new Set([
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
]);

const ownerAlertTitles = {
  en: {
    SUBSCRIBED: "New subscription",
    DID_RENEW: "Renewed",
    DID_FAIL_TO_RENEW: "Renewal failed",
    EXPIRED: "Subscription expired",
    GRACE_PERIOD_EXPIRED: "Grace period ended",
    DID_CHANGE_RENEWAL_STATUS: "Renewal status changed",
    REFUND: "Refund",
    REFUND_REVERSED: "Refund reversed",
    REVOKE: "Subscription revoked",
    OFFER_REDEEMED: "Offer redeemed",
    TEST: "Apple test notification",
  },
  "zh-CN": {
    SUBSCRIBED: "新订阅",
    DID_RENEW: "续费成功",
    DID_FAIL_TO_RENEW: "续费失败",
    EXPIRED: "订阅过期",
    GRACE_PERIOD_EXPIRED: "宽限期结束",
    DID_CHANGE_RENEWAL_STATUS: "续费状态变更",
    REFUND: "退款",
    REFUND_REVERSED: "退款撤销",
    REVOKE: "订阅撤销",
    OFFER_REDEEMED: "兑换优惠",
    TEST: "Apple 测试通知",
  },
} as const;

export function alertLocaleFrom(value: string | undefined): AlertLocale {
  return value?.trim() === "zh-CN" ? "zh-CN" : "en";
}

export function alertContextFrom(env: {
  ALERT_LOCALE?: string;
  APP_DISPLAY_NAME?: string;
}): AlertContext {
  return {
    locale: alertLocaleFrom(env.ALERT_LOCALE),
    appDisplayName: env.APP_DISPLAY_NAME?.trim() || "My App",
  };
}

export function shouldAlertOwner(
  environment: "production" | "sandbox",
  notificationType: string | undefined
): boolean {
  return environment === "production"
    && typeof notificationType === "string"
    && ownerAlertNotificationTypes.has(notificationType);
}

export function ownerAlertTitle(
  notificationType: string | undefined,
  offer: OfferFields = {},
  context: AlertContext = { locale: "en", appDisplayName: "My App" }
): string {
  const prefix = context.appDisplayName;
  if (notificationType === "SUBSCRIBED") {
    return `${prefix} · ${subscribedKind(offer, context.locale)}`;
  }
  const titles = ownerAlertTitles[context.locale];
  const title = notificationType
    ? titles[notificationType as keyof typeof titles]
    : undefined;
  const fallback = context.locale === "zh-CN"
    ? (notificationType ?? "订阅事件")
    : (notificationType ?? "subscription event");
  return `${prefix} · ${title ?? fallback}`;
}

export function processingFailureTitle(
  context: AlertContext = { locale: "en", appDisplayName: "My App" }
): string {
  return context.locale === "zh-CN"
    ? `${context.appDisplayName} · 通知处理失败`
    : `${context.appDisplayName} · Notification failed`;
}

export function processingFailureBody(
  input: {
    notificationType?: string;
    subtype?: string;
    errorStatus?: unknown;
    errorMessage: string;
  },
  context: AlertContext = { locale: "en", appDisplayName: "My App" }
): string {
  const lines = [
    input.notificationType,
    input.subtype,
    typeof input.errorStatus === "number" ? `status ${input.errorStatus}` : undefined,
    input.errorMessage,
  ].filter((line): line is string => Boolean(line));
  if (lines.length > 0) {
    return lines.join("\n");
  }
  return context.locale === "zh-CN"
    ? "App Store 通知已入库，但验签失败。"
    : "The App Store notification was stored, but verification failed.";
}

export function offerSummary(offer: OfferFields, locale: AlertLocale = "en"): string | undefined {
  switch (offer.offerType) {
  case 1:
    if (offer.offerDiscountType === "FREE_TRIAL") {
      return locale === "zh-CN" ? "介绍优惠 / 试用" : "Introductory offer / trial";
    }
    return locale === "zh-CN" ? "介绍优惠" : "Introductory offer";
  case 2:
    if (offer.offerIdentifier) {
      return locale === "zh-CN"
        ? `促销优惠 ${offer.offerIdentifier}`
        : `Promotional offer ${offer.offerIdentifier}`;
    }
    return locale === "zh-CN" ? "促销优惠" : "Promotional offer";
  case 3:
    if (offer.offerIdentifier) {
      return locale === "zh-CN"
        ? `兑换码 ${offer.offerIdentifier}`
        : `Offer code ${offer.offerIdentifier}`;
    }
    return locale === "zh-CN" ? "兑换码" : "Offer code";
  case 4:
    if (offer.offerIdentifier) {
      return locale === "zh-CN"
        ? `赢回优惠 ${offer.offerIdentifier}`
        : `Win-back offer ${offer.offerIdentifier}`;
    }
    return locale === "zh-CN" ? "赢回优惠" : "Win-back offer";
  default:
    return undefined;
  }
}

export function ownerAlertBody(
  input: {
    notificationType?: string;
    subtype?: string;
    productID?: string;
    expiresDateMs?: number;
  } & TransactionFields,
  context: AlertContext = { locale: "en", appDisplayName: "My App" }
): string {
  const locale = context.locale;
  const purchaseKind = offerSummary(input, locale)
    ?? (input.notificationType === "SUBSCRIBED"
      ? (locale === "zh-CN" ? "原价开通" : "Paid start")
      : undefined);
  const lines = [
    purchaseKind,
    storefrontLabel(input.storefront, locale),
    formatPrice(input.currency, input.priceMilli, locale),
    ownershipLabel(input.ownershipType, locale),
    transactionReasonLabel(input.transactionReason, locale),
    input.subtype,
    input.productID,
    formatExpiry(input.expiresDateMs, locale),
  ].filter((line): line is string => Boolean(line));
  if (lines.length > 0) {
    return lines.join("\n");
  }
  return locale === "zh-CN"
    ? "App Store 已推送一条正式订阅事件。"
    : "App Store sent a production subscription event.";
}

function subscribedKind(offer: OfferFields, locale: AlertLocale): string {
  switch (offer.offerType) {
  case 1:
    if (offer.offerDiscountType === "FREE_TRIAL") {
      return locale === "zh-CN" ? "试用开通" : "Trial started";
    }
    return locale === "zh-CN" ? "介绍优惠" : "Introductory offer";
  case 2:
    return locale === "zh-CN" ? "促销开通" : "Promotional offer";
  case 3:
    return locale === "zh-CN" ? "兑换优惠码" : "Offer code redeemed";
  case 4:
    return locale === "zh-CN" ? "赢回优惠" : "Win-back offer";
  default:
    return locale === "zh-CN" ? "新订阅" : "New subscription";
  }
}

function formatExpiry(expiresDateMs: number | undefined, locale: AlertLocale): string | undefined {
  if (typeof expiresDateMs !== "number") {
    return undefined;
  }
  if (locale === "zh-CN") {
    const formatted = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(expiresDateMs));
    return `到期 ${formatted}`;
  }
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(expiresDateMs));
  return `Expires ${formatted} UTC`;
}
