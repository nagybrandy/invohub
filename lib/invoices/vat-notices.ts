// lib/invoices/vat-notices.ts
// Composer guidance for a line's VAT category. There is deliberately no
// special excise category: the user picks a standard NAV code and the choice
// is theirs and their accountant's (owner decision, follows Számlázz.hu).
import { deriveNavCustomer } from "@/lib/nav/customer";
import { isLegacyVatCategory } from "@/lib/invoices/vat";
import type { VatCategory } from "@/lib/invoices/types";

export type VatNoticeKind = "legacyReselect" | "buyerCommunityVatMissing";

/** The buyer fields the composer has at hand. */
export type VatNoticeBuyer = { taxNumber?: string; euVatNumber?: string };

/** Categories NAV only accepts with an OTHER buyer that has a community VAT number (validation #69 / KBAET). */
const NEEDS_COMMUNITY_BUYER: VatCategory[] = ["EUFAD37", "KBAET"];

export function vatNoticesForLine(category: VatCategory, buyer: VatNoticeBuyer): VatNoticeKind[] {
  if (isLegacyVatCategory(category)) return ["legacyReselect"];
  if (NEEDS_COMMUNITY_BUYER.includes(category)) {
    const customer = deriveNavCustomer({
      name: "-",
      taxNumber: buyer.taxNumber?.trim() || undefined,
      euVatNumber: buyer.euVatNumber?.trim() || undefined,
      address: {},
    });
    if (customer.vatStatus !== "OTHER" || !customer.communityVatNumber) return ["buyerCommunityVatMissing"];
  }
  return [];
}

/** i18n key of the short help hint for a special category, undefined for taxed lines. */
export function vatCategoryHintKey(category: VatCategory): string | undefined {
  return category === "normal" ? undefined : `invoices.vat.hint.${category}`;
}

/** i18n key for a notice. */
export function vatNoticeKey(kind: VatNoticeKind): string {
  return `invoices.vat.${kind}`;
}
