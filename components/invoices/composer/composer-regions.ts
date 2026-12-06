// components/invoices/composer/composer-regions.ts
// Pure status of every clickable region of the composer's PDF view (spec
// docs/plans/2026-12-05-composer-pdf-view-redesign.md §2.3, §3, §4). It only
// CALLS the existing validators of composer-logic.ts — no rule is copied — and
// reads the composer state; saving and payloads stay in useInvoiceComposer.
import type { DocumentType } from "@/components/invoices/DocumentTypeTabs";
import {
  validateBuyerAddressStep,
  validateDueDate,
  validateExchangeRateInput,
  validateLineItemsStep,
  validatePartnerStep,
} from "@/components/invoices/composer/composer-logic";
import { addDaysIso } from "@/components/invoices/composer/useInvoiceComposer";
import type { BillingSettings } from "@/lib/companies/billing-settings";
import { requiresExchangeRate } from "@/lib/invoices/exchange-rate";
import type { InvoiceCurrency, InvoiceLineItem, PaymentMethod } from "@/lib/invoices/types";

export type RegionStatus = "filled" | "default" | "missing" | "error" | "locked";

/** Fixed ids, plus `line:<lineItemId>`. Also the suffix of `composer-region-<id>` test IDs. */
export type RegionId =
  | "docType"
  | "number"
  | "seller"
  | "issueDate"
  | "fulfillmentDate"
  | "dueDate"
  | "paymentMethod"
  | "currency"
  | "exchangeRate"
  | "buyer"
  | "addLine"
  | "bankAccount"
  | "notes"
  | "footer"
  | "dispatch"
  | `line:${string}`;

export type RegionState = { status: RegionStatus; messageKey?: string };

export type ComposerRegionsInput = {
  mode: "create" | "edit";
  documentType: DocumentType;
  /** YYYY-MM-DD, injected so the result is deterministic. */
  today: string;
  /** True after a failed Kiállítás / Piszkozat: missing escalates to error. */
  attempted: boolean;
  issueDate: string;
  fulfillmentDate: string;
  /** A recurring-origin draft: the teljesítés date is required and never defaulted. */
  fulfillmentRequired?: boolean;
  dueDate: string;
  paymentMethod: PaymentMethod;
  currency: InvoiceCurrency;
  language: string;
  exchangeRate: string;
  clientName: string;
  clientZip: string;
  clientCity: string;
  clientAddress: string;
  clientEmail: string;
  emailOnSend: boolean;
  lineItems: InvoiceLineItem[];
  notes: string;
  company: Pick<
    BillingSettings,
    "defaultPaymentTermDays" | "defaultPaymentMethod" | "defaultCurrency" | "defaultLanguage" | "defaultNote"
  > | null;
  companyProfileIncomplete: boolean;
};

export type ComposerRegions = {
  regions: Record<string, RegionState>;
  /** Regions that block "Kiállítás", in reading order. */
  missingForIssue: RegionId[];
  /** The subset that also blocks "Piszkozat mentése". */
  missingForDraft: RegionId[];
};

export function composerRegions(input: ComposerRegionsInput): ComposerRegions {
  const regions: Record<string, RegionState> = {};
  const issue: RegionId[] = [];
  const draft: RegionId[] = [];
  const create = input.mode === "create";
  const company = input.company;

  const block = (id: RegionId, messageKey: string, blocksDraft: boolean, invalid = false) => {
    regions[id] = { status: input.attempted || invalid ? "error" : "missing", messageKey };
    issue.push(id);
    if (blocksDraft) draft.push(id);
  };
  const quiet = (id: RegionId, isDefault: boolean) => {
    regions[id] = { status: create && isDefault ? "default" : "filled" };
  };

  regions.docType = { status: "filled" };
  regions.number = { status: "locked" };

  if (input.companyProfileIncomplete) {
    regions.seller = { status: "error", messageKey: "invoices.composer.companyProfileIncomplete" };
    issue.push("seller");
  } else {
    regions.seller = { status: "locked" };
  }

  quiet("issueDate", input.issueDate === input.today);
  if (input.fulfillmentRequired && !input.fulfillmentDate.trim()) {
    block("fulfillmentDate", "recurring.fulfillmentRequired", false);
  } else {
    quiet("fulfillmentDate", input.fulfillmentDate === input.today);
  }

  const dueCheck = validateDueDate(input.issueDate, input.dueDate);
  if (!dueCheck.valid) block("dueDate", dueCheck.errorKey!, true, true);
  else quiet("dueDate", input.dueDate === addDaysIso(input.issueDate, company?.defaultPaymentTermDays ?? 8));

  quiet("paymentMethod", input.paymentMethod === (company?.defaultPaymentMethod ?? "transfer"));
  quiet("currency", input.currency === (company?.defaultCurrency ?? "HUF"));

  if (requiresExchangeRate(input.currency)) {
    const rateCheck = validateExchangeRateInput(input.exchangeRate, input.currency);
    if (!rateCheck.valid) block("exchangeRate", rateCheck.errorKey!, true, rateCheck.errorKey?.endsWith("Invalid"));
    else regions.exchangeRate = { status: "filled" };
  }

  // Buyer: the name blocks drafts too; the address (Áfa tv. 169. § e) and an
  // e-mail for "send" only block Kiállítás. A díjbekérő never needs the address.
  const nameCheck = validatePartnerStep(input.clientName);
  const addressNeeded = input.documentType !== "proforma";
  if (!nameCheck.valid) {
    block("buyer", nameCheck.errorKey!, true);
  } else if (addressNeeded && !validateBuyerAddressStep(input).valid) {
    block("buyer", "invoices.errors.buyerAddressRequired", false);
  } else if (input.emailOnSend && !input.clientEmail.trim()) {
    block("buyer", "invoices.errors.clientEmailRequired", false);
  } else {
    regions.buyer = { status: "filled" };
  }

  // Lines: a document needs one with a description; the first line carries the mark.
  const linesCheck = validateLineItemsStep(input.lineItems);
  input.lineItems.forEach((item, index) => {
    const id: RegionId = `line:${item.id}`;
    // A price or quantity without a description: the line is dropped from the
    // document, so say so instead of showing a quiet "default".
    const orphan = !item.description.trim() && (item.unitPrice !== 0 || item.quantity !== 1);
    const orphanKey = "composer.region.lineDescriptionMissing";
    if (!linesCheck.valid && index === 0) block(id, orphan ? orphanKey : linesCheck.errorKey!, true, orphan);
    else if (orphan) block(id, orphanKey, false, true);
    else regions[id] = { status: item.description.trim() ? "filled" : "default" };
  });
  if (input.lineItems.length === 0 && !linesCheck.valid) block("addLine", linesCheck.errorKey!, true);
  else regions.addLine = { status: "filled" };

  regions.bankAccount = { status: "locked" };
  quiet("notes", !!company?.defaultNote && input.notes === company.defaultNote);
  if (!create || !company?.defaultNote) regions.notes = { status: "filled" };
  regions.footer = { status: "locked" };
  regions.dispatch = { status: "filled" };

  // Reading order for the checklist: buyer before lines, dates in between.
  const order = (ids: RegionId[]) => {
    const rank = (id: RegionId) =>
      id === "seller" ? 0 : id === "fulfillmentDate" ? 1 : id === "dueDate" ? 1 : id === "exchangeRate" ? 2 : id === "buyer" ? 3 : 4;
    return [...ids].sort((a, b) => rank(a) - rank(b));
  };
  return { regions, missingForIssue: order(issue), missingForDraft: order(draft) };
}

/** The region a `focusField` of the composer hook belongs to. */
export function regionForFocusField(
  focusField: string | null | undefined,
  lineItems: InvoiceLineItem[]
): RegionId | null {
  if (!focusField) return null;
  if (focusField === "clientName" || focusField === "clientZip") return "buyer";
  if (focusField === "exchangeRate") return "exchangeRate";
  if (focusField === "dueDate") return "dueDate";
  if (focusField === "fulfillmentDate") return "fulfillmentDate";
  const match = /^lineItem-(\d+)-/.exec(focusField);
  if (match) {
    const item = lineItems[Number(match[1])];
    return item ? `line:${item.id}` : null;
  }
  return null;
}
