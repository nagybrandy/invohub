// lib/webshop/decide.ts
// Pure auto-finalize decision. A closed allow-list: the order finalizes only
// when NO reason is raised; any unrecognised condition must default to draft.
//
// TODO(owner-decision): the following stay drafts until the owner signs off
// (tax-gated; auto-finalize also triggers NAV auto-submit):
//   - prepaid orders where teljesítés = payment date (előlegszámla question)
//   - data retention of orderSnapshot (90 days proposed)
//   - EU-consumer (OSS) orders - always routed to draft here
import type { MapResult } from "@/lib/webshop/order-to-invoice";
import type { ReviewReason, WebshopAddress, WebshopOrderV1 } from "@/lib/webshop/types";

export type DecideContext = {
  /** WEBSHOP_AUTO_FINALIZE_ENABLED set AND connection.settings.autoFinalize !== false. */
  autoFinalizeEnabled: boolean;
  /** assertCompanyProfileComplete would pass. */
  sellerProfileComplete: boolean;
  today: string; // YYYY-MM-DD Europe/Budapest
  connectionCreatedAt: string; // ISO
  /** true for HUF, or when the MNB rate was resolved on the created draft. */
  exchangeRateKnown: boolean;
};

export type Decision = { outcome: "finalize" | "draft"; reasons: ReviewReason[] };

const EU_MEMBERS = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
]);
const FRESH_DAYS = 8;

/** Env gate. Default off: every order becomes a draft. */
export function autoFinalizeGateOpen(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.WEBSHOP_AUTO_FINALIZE_ENABLED?.trim().toLowerCase();
  return v === "1" || v === "true";
}

function countryReason(address: WebshopAddress | null | undefined, isB2B: boolean, missingIsError: boolean): ReviewReason | null {
  const c = (address?.country ?? "").trim().toUpperCase();
  if (c === "HU") return null;
  if (!c && !missingIsError) return null; // absent shipping = same as billing
  if (!/^[A-Z]{2}$/.test(c)) return { code: "missingAddress", blocking: true };
  if (!EU_MEMBERS.has(c)) return { code: "thirdCountry", blocking: false };
  return { code: isB2B ? "euBusiness" : "euConsumerOss", blocking: false };
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function decideOrder(order: WebshopOrderV1, mapped: MapResult, ctx: DecideContext): Decision {
  const reasons: ReviewReason[] = [...mapped.reasons];
  const add = (r: ReviewReason | null) => {
    if (r && !reasons.some((x) => x.code === r.code && x.lineIndex === r.lineIndex)) reasons.push(r);
  };
  const { buyer } = order;
  const billing = buyer.billing ?? {};
  const isB2B = mapped.isB2B;

  // 1 gate
  if (!ctx.autoFinalizeEnabled) add({ code: "autoFinalizeDisabled", blocking: false });

  // 2-3 countries (goods leaving HU change VAT treatment even with an HU billing address)
  add(countryReason(billing, isB2B, true));
  if (buyer.shipping) add(countryReason(buyer.shipping, isB2B, false));

  // 4 address
  const filled = (s?: string) => !!s && s.trim().length > 0;
  const hasName = filled(mapped.invoice.clientName);
  if (!(hasName && filled(billing.zip) && filled(billing.city) && filled(billing.line1))) {
    add({ code: "missingAddress", blocking: true });
  }

  // 10 freshness
  const f = mapped.invoice.fulfillmentDate;
  const createdOk = Date.parse(order.order.createdAt) >= Date.parse(ctx.connectionCreatedAt);
  // (a missing fulfillment date is already reported by the mapper)
  if (!createdOk || (f && daysBetween(f, ctx.today) > FRESH_DAYS)) {
    add({ code: "staleOrder", blocking: false });
  }

  // 11 exchange rate
  if (!ctx.exchangeRateKnown) add({ code: "exchangeRateMissing", blocking: false });

  // 12 seller profile
  if (!ctx.sellerProfileComplete) add({ code: "companyProfileIncomplete", blocking: true });

  // 13 sanity
  const items = mapped.invoice.lineItems;
  if (items.length < 1 || !(mapped.grossTotal > 0) || items.some((l) => !(l.quantity > 0))) {
    add({ code: "unsupportedOrder", blocking: true });
  }

  // Any negative line (fee credit) is never auto-finalized: explicit NON-blocking reason (the user confirms at issue time).
  const negativeIndex = order.lines.findIndex((l) => l.netTotal < 0 || l.taxTotal < 0);
  if (negativeIndex >= 0) add({ code: "negativeLine", blocking: false, lineIndex: negativeIndex });

  // Rows 5-9 (tax number, VAT, totals, fulfillment date) come from the mapper.
  return { outcome: reasons.length === 0 ? "finalize" : "draft", reasons };
}
