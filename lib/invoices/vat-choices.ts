// lib/invoices/vat-choices.ts
// Which VAT treatments a line may get, given who sells and who buys. Shared by
// the invoice editor (composer) and the assistant's invoice form so both offer
// and refuse the same choices. Pure: no DB, no React.
//
// [NEEDS SIGN-OFF: tax] The rules and the TAM legal references below must be
// checked by a Hungarian tax professional before this ships.
import type { InvoiceLineItem, VatCategory } from "@/lib/invoices/types";
import { VAT_CATEGORIES } from "@/lib/invoices/vat";

export type VatChoiceContext = {
  /** The seller's company profile is alanyi adómentes (Áfa tv. XIII. fejezet). */
  sellerVatExempt: boolean;
  /** The buyer has a valid Hungarian tax number (domestic reverse charge needs one). */
  buyerHasTaxNumber: boolean;
};

/**
 * FAD here is the DOMESTIC reverse charge (NAV vatDomesticReverseCharge, Áfa tv.
 * 142. §): the buyer must be a Hungarian taxable person, so only a well-formed
 * Hungarian tax number counts. An EU VAT number alone does not (EU B2B services
 * are a place-of-supply case, not this category).
 */
export function buyerHasTaxNumber(buyer: { taxNumber?: string | null }): boolean {
  return /^\d{8}-\d-\d{2}$/.test(buyer.taxNumber?.trim() ?? "");
}

/** NAV OSA vatExemption reason limit. */
export const VAT_REASON_MAX = 200;

/**
 * The categories a line may take:
 * - an alanyi adómentes seller: AAM only (its editor shows no VAT picker);
 * - anyone else: never AAM;
 * - fordított adózás (FAD) only to a buyer with a tax number — reverse charge
 *   moves the VAT to the buyer, who must be a Hungarian taxable person (Áfa tv. 142. §).
 *   Which 142. § case applies is still the seller's call (see the PR's sign-off list).
 */
export function allowedVatCategories(ctx: VatChoiceContext): VatCategory[] {
  if (ctx.sellerVatExempt) return ["AAM"];
  return VAT_CATEGORIES.filter((c) => c !== "AAM" && (c !== "FAD" || ctx.buyerHasTaxNumber));
}

export type TamActivityId = "health" | "education" | "sport" | "realEstateRental";

/**
 * Tárgyi adómentes activities an EV commonly invoices, each with the Áfa tv.
 * point that exempts it. The printed reason (and the NAV vatExemption reason)
 * carries the reference instead of a bare "Tárgyi adómentes".
 *
 * Sources (checked 2026-12-07; the official text on njt.hu was not reachable from
 * the build environment, so every line still needs a tax professional's check):
 * - 85. § (1) b) humán-egészségügyi ellátás — orvosivallalkozas.hu, mersz.hu
 * - 85. § (1) i) oktatás, képzés — nav.gov.hu "2020 7 Adózási kérdés" (2020-07-08)
 * - 85. § (1) m) sportszolgáltatás — adozona.hu Áfa tv. magyarázat
 * - 86. § (1) l) ingatlan bérbeadása — nav.gov.hu "A jogszabályi háttér áttekintése" (ingatlan)
 * TODO(tax sign-off): verify each letter against the hatályos Áfa tv. and add
 * further activities only with a verified reference.
 */
export const TAM_ACTIVITIES: { id: TamActivityId; legalRef: string; activityHu: string }[] = [
  { id: "health", legalRef: "Áfa tv. 85. § (1) b)", activityHu: "humán-egészségügyi ellátás" },
  { id: "education", legalRef: "Áfa tv. 85. § (1) i)", activityHu: "oktatás, képzés" },
  { id: "sport", legalRef: "Áfa tv. 85. § (1) m)", activityHu: "sportszolgáltatás" },
  { id: "realEstateRental", legalRef: "Áfa tv. 86. § (1) l)", activityHu: "ingatlan bérbeadása" },
];

export function isTamActivityId(value: unknown): value is TamActivityId {
  return TAM_ACTIVITIES.some((a) => a.id === value);
}

/** The reason printed on the invoice and sent to NAV for a TAM line of this activity. */
export function tamExemptionReason(id: TamActivityId): string {
  const a = TAM_ACTIVITIES.find((x) => x.id === id)!;
  return `Tárgyi adómentes – ${a.legalRef} (${a.activityHu})`;
}

/** Which activity a stored reason was written for, if it is one of ours. */
export function tamActivityFromReason(reason: string | null | undefined): TamActivityId | undefined {
  const trimmed = reason?.trim();
  if (!trimmed) return undefined;
  return TAM_ACTIVITIES.find((a) => tamExemptionReason(a.id) === trimmed)?.id;
}

export type VatChoiceProblem =
  | "aamNotExempt"
  | "reverseChargeNeedsTaxNumber"
  | "tamNeedsActivity"
  | "sellerExemptCannotChargeVat";

/**
 * Why a line's VAT treatment cannot be issued, or undefined when it can. A TAM
 * line needs a legal reference: one of TAM_ACTIVITIES, or a hand-written reason
 * that cites a paragraph (§) itself. An exempt seller only gets
 * "sellerExemptCannotChargeVat", for a taxed line.
 */
export function vatChoiceProblem(
  line: Pick<InvoiceLineItem, "vatCategory" | "vatExemptionReason">,
  ctx: VatChoiceContext
): VatChoiceProblem | undefined {
  if (ctx.sellerVatExempt) {
    // An alanyi adómentes seller may not charge VAT (VAT audit 2026-12-08 #2,
    // owner approved 2026-12-10): the API/MCP path could issue a 27% line.
    // TODO(needs-human-review): whether TAM / FAD / ATK / EU codes are valid
    // for an exempt seller is not verified, so only taxed lines are refused.
    return line.vatCategory === "normal" ? "sellerExemptCannotChargeVat" : undefined;
  }
  if (line.vatCategory === "AAM") return "aamNotExempt";
  if (line.vatCategory === "FAD" && !ctx.buyerHasTaxNumber) return "reverseChargeNeedsTaxNumber";
  if (line.vatCategory === "TAM") {
    const reason = line.vatExemptionReason?.trim() ?? "";
    if (!reason.includes("§") || reason.length > VAT_REASON_MAX) return "tamNeedsActivity";
  }
  return undefined;
}
