// components/invoices/composer/composer-logic.ts
// Pure helpers for the invoice composer: save-action → status mapping and
// step validation. Kept dependency-free so they're trivial to unit test
// without rendering anything (INV-1, INV-2, INV-4, INV-8, INV-15).
import type { DocumentType } from "@/components/invoices/DocumentTypeTabs";
import {
  lineItemNetTotal,
  lineItemVatAmount,
} from "@/lib/invoices/calculations";
import { lineItemEffectiveVatRate } from "@/lib/invoices/calculations";
import { parseExchangeRateInput, requiresExchangeRate } from "@/lib/invoices/exchange-rate";
import type { InvoiceCurrency, InvoiceLineItem, InvoiceStatus } from "@/lib/invoices/types";
import { vatChoiceProblem, type VatChoiceContext, type VatChoiceProblem } from "@/lib/invoices/vat-choices";

export type ComposerStepId = "partner" | "items" | "review";

export const COMPOSER_STEP_ORDER: ComposerStepId[] = ["partner", "items", "review"];

export type ComposerDesktopLayout = {
  /** Whether the sticky 400px ComposerSummary column renders on this step. */
  showSummaryColumn: boolean;
  /** The form column's max width, or undefined for "no cap" (composer-line-item-horizontal-scroll-1440). */
  formMaxWidth: number | undefined;
};

/**
 * composer-line-item-horizontal-scroll-1440: the items step gets the full
 * content width — no 400px summary column, no 720px form cap — so the
 * 860px line-item grid (grid-columns.ts) fits without scrolling inside its
 * own card at 1440px. Partner and Ellenőrzés keep the summary + cap exactly
 * as before (see docs/decisions/2026-09-18-composer-items-step-full-width-grid.md).
 */
export function composerDesktopLayout(step: ComposerStepId): ComposerDesktopLayout {
  if (step === "items") {
    return { showSummaryColumn: false, formMaxWidth: undefined };
  }
  return { showSummaryColumn: true, formMaxWidth: 720 };
}

/** Viewport width from which the composer shows the live PDF beside the form. */
export const SIDE_PREVIEW_BREAKPOINT = 1024;

export type ComposerPreviewLayout = {
  /** The viewport is wide enough for the side panel at all. */
  sideAvailable: boolean;
  /** The side panel is actually rendered (available and not hidden by the user). */
  side: boolean;
  /** Side panel width in px (A4 scaled to fit). */
  previewWidth: number;
  /** Height of the embedded PDF frame in px. */
  previewHeight: number;
};

/**
 * Owner feedback 2026-09-22: while creating/editing an invoice the real PDF
 * is always visible beside the form on wide screens; narrower screens get an
 * "Előnézet" button (drawer) instead. The user can hide the side panel to
 * give the step-2 line-item grid the full width back.
 */
export function composerPreviewLayout(
  viewport: { width: number; height: number },
  hidden: boolean
): ComposerPreviewLayout {
  const sideAvailable = viewport.width >= SIDE_PREVIEW_BREAKPOINT;
  const previewWidth = viewport.width >= 1600 ? 560 : viewport.width >= 1280 ? 460 : 380;
  // Sticky panel: viewport minus the page's top padding, the panel header
  // and the draft note — never shorter than a readable half page.
  const previewHeight = Math.max(480, Math.round(viewport.height - 150));
  return { sideAvailable, side: sideAvailable && !hidden, previewWidth, previewHeight };
}

/** INV-6: suggested units of measure for the line-item grid's "Egység" column. */
export const UNIT_OPTIONS = ["db", "óra", "nap", "hó", "km", "kg", "m²", "alkalom"];

/** The three ways a composer save can be triggered (spec §2.5). */
export type SaveAction = "draft" | "finalize" | "finalizeAndSend";

/**
 * INV-15: `sent` is only ever persisted when the user explicitly chose
 * "Véglegesítés és küldés" — "Véglegesítés" alone saves `unpaid` and sends
 * nothing. A proforma document type always saves as `proforma` regardless
 * of which button was pressed, matching the pre-composer behaviour.
 */
export function resolveStatusForAction(
  action: SaveAction,
  documentType: DocumentType
): InvoiceStatus {
  if (documentType === "proforma") return "proforma";
  if (action === "draft") return "draft";
  if (action === "finalize") return "unpaid";
  return "sent";
}

/**
 * Does this save also e-mail the document? Either the action says so
 * ("Véglegesítés és küldés") or the review step's toggle does. It used to
 * need both, which meant the action named "és küldés" sent nothing unless
 * the user had also flipped a toggle that defaults to off — and flipping
 * that toggle before a plain "Véglegesítés" did nothing either. A draft is
 * never sent: it has no number yet.
 */
export function shouldSendOnAction(action: SaveAction, emailOnSend: boolean): boolean {
  if (action === "draft") return false;
  return action === "finalizeAndSend" || emailOnSend;
}

export type StepValidationResult = {
  valid: boolean;
  /** i18n key for the first blocking error, if any. */
  errorKey?: string;
  /** Field to focus when this step's error is surfaced. */
  focusField?: string;
};

/** INV-4: partner name is the only required field in step 1. */
export function validatePartnerStep(clientName: string): StepValidationResult {
  if (clientName.trim()) return { valid: true };
  return {
    valid: false,
    errorKey: "invoices.errors.clientRequired",
    focusField: "clientName",
  };
}

/**
 * Áfa tv. 169. § e) requires the buyer's name AND address on a finalized
 * document — checked only when the save action actually finalizes (see
 * SaveAction below); a draft may stay incomplete. Focuses the zip field,
 * the first of the three address inputs in the "Ügyfél adatai" panel
 * (StepPartner.tsx).
 */
export function validateBuyerAddressStep(fields: {
  clientZip: string;
  clientCity: string;
  clientAddress: string;
}): StepValidationResult {
  if (fields.clientZip.trim() && fields.clientCity.trim() && fields.clientAddress.trim()) {
    return { valid: true };
  }
  return {
    valid: false,
    errorKey: "invoices.errors.buyerAddressRequired",
    focusField: "clientZip",
  };
}

/** INV-4: at least one line item needs a description before it counts. */
export function validateLineItemsStep(lineItems: InvoiceLineItem[]): StepValidationResult {
  if (lineItems.some((item) => item.description.trim())) return { valid: true };
  return {
    valid: false,
    errorKey: "invoices.errors.lineItemRequired",
    focusField: "lineItem-0-description",
  };
}

const VAT_PROBLEM_KEYS: Record<VatChoiceProblem, string> = {
  aamNotExempt: "invoices.errors.vatAamNotExempt",
  reverseChargeNeedsTaxNumber: "invoices.errors.vatReverseChargeNeedsTaxNumber",
  tamNeedsActivity: "invoices.errors.vatTamNeedsActivity",
  sellerExemptCannotChargeVat: "invoices.errors.vatSellerExemptCannotChargeVat",
};

/**
 * [NEEDS SIGN-OFF: tax] Finalize-time check that each line's VAT treatment fits
 * the seller and the buyer (lib/invoices/vat-choices.ts): no AAM from a
 * VAT-registered seller, no fordított adózás to a buyer without a tax number,
 * no TAM without its legal reference. Lines without a description are not
 * saved, so they are skipped. A draft is never blocked by this.
 */
export function validateLineItemsVat(lineItems: InvoiceLineItem[], ctx: VatChoiceContext): StepValidationResult {
  for (let i = 0; i < lineItems.length; i++) {
    const item = lineItems[i];
    if (!item.description.trim()) continue;
    const problem = vatChoiceProblem(item, ctx);
    if (problem) return { valid: false, errorKey: VAT_PROBLEM_KEYS[problem], focusField: `lineItem-${i}-vat` };
  }
  return { valid: true };
}

/**
 * The guard the stepper's "Tovább" runs before it leaves a step. Saving
 * already validates everything (useInvoiceComposer.save), but a wizard that
 * silently walks past a required field only reports the problem at the very
 * end — so each step re-uses its own validator on the way out. The review
 * step is last, so nothing follows it to block.
 */
export function validateComposerStep(
  step: ComposerStepId,
  fields: { clientName: string; lineItems: InvoiceLineItem[] }
): StepValidationResult {
  if (step === "partner") return validatePartnerStep(fields.clientName);
  if (step === "items") return validateLineItemsStep(fields.lineItems);
  return { valid: true };
}

/** INV-8: the due date may never sit before the issue date. */
export function validateDueDate(issueDate: string, dueDate: string): StepValidationResult {
  if (!issueDate || !dueDate || dueDate >= issueDate) return { valid: true };
  return {
    valid: false,
    errorKey: "invoices.errors.dueBeforeIssue",
    focusField: "dueDate",
  };
}

/**
 * A non-HUF invoice needs a manually entered, positive HUF exchange rate
 * before it can be saved (spec §2, AC12) — a HUF invoice never needs one,
 * blank or not. Accepts both "390,5" and "390.5" (parseExchangeRateInput).
 */
export function validateExchangeRateInput(
  raw: string,
  currency: InvoiceCurrency
): StepValidationResult {
  if (!requiresExchangeRate(currency)) return { valid: true };
  if (!raw.trim()) {
    return {
      valid: false,
      errorKey: "invoices.errors.exchangeRateRequired",
      focusField: "exchangeRate",
    };
  }
  if (parseExchangeRateInput(raw) === null) {
    return {
      valid: false,
      errorKey: "invoices.errors.exchangeRateInvalid",
      focusField: "exchangeRate",
    };
  }
  return { valid: true };
}

/** Step 3 requires a client e-mail before the "send" toggle can be turned on. */
export function canEnableEmailOnSend(clientEmail: string): boolean {
  return clientEmail.trim().length > 0;
}

export type VatBreakdownRow = {
  /** "normal-27" for a taxed rate, or the VatCategory code for an exempt one. */
  key: string;
  /** e.g. "27%" or "AAM". */
  label: string;
  net: number;
  vat: number;
};

/**
 * Groups line items into the VAT rows shown under the line-item grid
 * (spec §2.4: "ÁFA (27%)" / "ÁFA (AAM 0%)" per rate/category) and in the
 * sticky summary. Always returns at least an empty array — the caller
 * decides what "no rows yet" looks like.
 */
export function groupVatRows(lineItems: InvoiceLineItem[]): VatBreakdownRow[] {
  const rows = new Map<string, VatBreakdownRow>();
  for (const item of lineItems) {
    if (!item.description.trim()) continue;
    const isNormal = item.vatCategory === "normal";
    const rate = lineItemEffectiveVatRate(item);
    const key = isNormal ? `normal-${rate}` : item.vatCategory;
    const label = isNormal ? `${rate}%` : item.vatCategory;
    const existing = rows.get(key);
    const net = lineItemNetTotal(item);
    const vat = lineItemVatAmount(item);
    if (existing) {
      existing.net += net;
      existing.vat += vat;
    } else {
      rows.set(key, { key, label, net, vat });
    }
  }
  return Array.from(rows.values());
}
