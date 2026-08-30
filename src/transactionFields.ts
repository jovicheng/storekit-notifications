import type { JWSTransactionDecodedPayload } from "@apple/app-store-server-library";

import type { AlertLocale } from "./notifyPolicy";

export interface TransactionFields {
  offerType?: number;
  offerIdentifier?: string;
  offerDiscountType?: string;
  offerPeriod?: string;
  storefront?: string;
  storefrontId?: string;
  currency?: string;
  priceMilli?: number;
  transactionReason?: string;
  ownershipType?: string;
  webOrderLineItemId?: string;
  originalPurchaseDateMs?: number;
}

export function transactionFieldsFrom(
  transaction: JWSTransactionDecodedPayload | undefined
): TransactionFields {
  return {
    offerType: typeof transaction?.offerType === "number" ? transaction.offerType : undefined,
    offerIdentifier: transaction?.offerIdentifier,
    offerDiscountType: typeof transaction?.offerDiscountType === "string"
      ? transaction.offerDiscountType
      : undefined,
    offerPeriod: transaction?.offerPeriod,
    storefront: transaction?.storefront,
    storefrontId: transaction?.storefrontId,
    currency: transaction?.currency,
    priceMilli: typeof transaction?.price === "number" ? transaction.price : undefined,
    transactionReason: typeof transaction?.transactionReason === "string"
      ? transaction.transactionReason
      : undefined,
    ownershipType: typeof transaction?.inAppOwnershipType === "string"
      ? transaction.inAppOwnershipType
      : undefined,
    webOrderLineItemId: transaction?.webOrderLineItemId,
    originalPurchaseDateMs: typeof transaction?.originalPurchaseDate === "number"
      ? transaction.originalPurchaseDate
      : undefined,
  };
}

export function formatPrice(
  currency: string | undefined,
  priceMilli: number | undefined,
  locale: AlertLocale = "en"
): string | undefined {
  if (!currency || typeof priceMilli !== "number") {
    return undefined;
  }
  const amount = priceMilli / 1000;
  return `${currency} ${amount.toLocaleString(locale === "zh-CN" ? "zh-CN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ownershipLabel(
  ownershipType: string | undefined,
  locale: AlertLocale = "en"
): string | undefined {
  if (ownershipType !== "FAMILY_SHARED") {
    return undefined;
  }
  return locale === "zh-CN" ? "家庭共享" : "Family Sharing";
}

export function transactionReasonLabel(
  reason: string | undefined,
  locale: AlertLocale = "en"
): string | undefined {
  switch (reason) {
  case "PURCHASE":
    return locale === "zh-CN" ? "购买" : "Purchase";
  case "RENEWAL":
    return locale === "zh-CN" ? "续费" : "Renewal";
  default:
    return undefined;
  }
}
