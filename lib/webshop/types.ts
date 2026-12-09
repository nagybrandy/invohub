// lib/webshop/types.ts
// Webshop order payload (schemaVersion 1) and review-reason types.

export type WebshopAddress = {
  country?: string;
  zip?: string;
  city?: string;
  line1?: string;
  line2?: string;
};

export type WebshopLine = {
  type: "product" | "shipping" | "fee";
  name: string;
  sku?: string;
  quantity: number;
  unit?: string;
  netTotal: number;
  taxTotal: number;
  netSubtotal?: number;
  taxRatePercent?: number | null;
};

export type WebshopOrderV1 = {
  schemaVersion: 1;
  mode: "live" | "test";
  force?: boolean;
  shop?: { platform?: string; url?: string; pluginVersion?: string };
  order: {
    id: string;
    number?: string;
    status?: string;
    createdAt: string;
    paidAt?: string | null;
    fulfilledAt?: string | null;
    currency: string;
    pricesIncludeTax?: boolean;
    total: number;
    totalTax: number;
    customerNote?: string;
  };
  buyer: {
    isCompany: boolean;
    companyName?: string;
    firstName?: string;
    lastName?: string;
    taxNumber?: string | null;
    euVatNumber?: string | null;
    email?: string;
    billing?: WebshopAddress | null;
    shipping?: WebshopAddress | null;
  };
  lines: WebshopLine[];
  discounts?: { code: string; netAmount?: number; taxAmount?: number }[];
  payment?: { method?: "card" | "transfer" | "cod" | "cash" | "other"; methodTitle?: string; transactionId?: string };
};

export const REASON_CODES = [
  "autoFinalizeDisabled",
  "euConsumerOss",
  "euBusiness",
  "thirdCountry",
  "missingAddress",
  "invalidTaxNumber",
  "taxNumberUnverified",
  "domesticTaxNumberMissing",
  "unknownVat",
  "vatMismatch",
  "totalMismatch",
  "missingFulfillmentDate",
  "staleOrder",
  "exchangeRateMissing",
  "companyProfileIncomplete",
  "unsupportedOrder",
  "negativeLine",
  "orderRefunded",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** UI copy is i18n keyed by `code`; the server never stores display strings. */
export type ReviewReason = {
  code: ReasonCode;
  blocking: boolean;
  lineIndex?: number;
  detail?: Record<string, string | number>;
};

/** Result of the seller-side NAV adószám lookup (null = not attempted / unavailable). */
export type TaxpayerCheck =
  | { status: "valid"; name?: string; zipCode?: string; city?: string; address?: string; country?: string; incorporation?: string }
  | { status: "invalid" };
