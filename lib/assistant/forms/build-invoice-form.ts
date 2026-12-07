// lib/assistant/forms/build-invoice-form.ts
// Builds the invoice form card from a draft tool's own state (spec §2.3 prefill
// order). Pure: the tool passes in what it already resolved. The model's tool
// arguments only prefill editable inputs; nothing here counts as confirmed.
import type { FormCardData, FormPartner, InvoiceFormLine, VatCode } from "@/lib/assistant/cards";
import { FORM_FALLBACK_TERM_DAYS, FORM_VAT_OPTIONS, invoiceFormContext } from "@/lib/assistant/forms/invoice-form";
import { addDays, type ParsedLineItem } from "@/lib/assistant/tools/draft-shared";
import { createId } from "@/lib/id";

export type FormPrefillInput = {
  lineItems?: ParsedLineItem[];
  issueDate?: string;
  dueDate?: string;
  dueInDays?: number;
  currency?: string;
  paymentMethod?: "transfer" | "cash" | "card" | "other";
};

export type FormCompany = {
  vatExempt?: boolean | null;
  defaultVatRate?: number | null;
  defaultPaymentTermDays?: number | null;
  defaultPaymentMethod?: string | null;
  defaultCurrency?: string | null;
} | null;

export type BuildInvoiceFormArgs = {
  documentType: "invoice" | "proforma" | "advance";
  partner: FormPartner;
  input?: FormPrefillInput;
  company: FormCompany;
  today: string;
  missing: string[];
  mode?: "create" | "update";
  draftId?: string;
};

const COMPANY_NAME = /\b(kft|bt|zrt|nyrt|kkt|kht|egyesület|alapítvány|ev|e\.v\.)\b\.?/i;

/** A buyer that is not saved: the typed name plus whatever the model already knew. Private by default. */
export function newBuyerPartner(input: {
  clientName?: string;
  clientTaxNumber?: string;
  clientType?: "private_person" | "company";
  clientZipCode?: string;
  clientCity?: string;
  clientAddress?: string;
  clientCountry?: string;
}): Extract<FormPartner, { mode: "new" }> {
  const name = input.clientName?.trim() ?? "";
  const company = input.clientType ? input.clientType === "company" : Boolean(input.clientTaxNumber) || COMPANY_NAME.test(name);
  return {
    mode: "new",
    clientType: company ? "company" : "private",
    name,
    ...(input.clientTaxNumber ? { taxNumber: input.clientTaxNumber } : {}),
    ...(input.clientZipCode ? { zipCode: input.clientZipCode } : {}),
    ...(input.clientCity ? { city: input.clientCity } : {}),
    ...(input.clientAddress ? { address: input.clientAddress } : {}),
    country: (input.clientCountry ?? "HU").toUpperCase(),
  };
}

function defaultVat(company: FormCompany): VatCode | null {
  if (company?.vatExempt) return "AAM";
  const d = company?.defaultVatRate;
  if (d !== null && d !== undefined && (FORM_VAT_OPTIONS as string[]).includes(String(d))) return String(d) as VatCode;
  return null;
}

export function buildInvoiceForm(args: BuildInvoiceFormArgs): FormCardData {
  const { company, input = {} } = args;
  const options = invoiceFormContext(company);
  const fallbackVat = defaultVat(company);

  const lineItems: InvoiceFormLine[] = input.lineItems?.length
    ? input.lineItems.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unit: l.unit ?? "db",
        unitPrice: l.unitPrice,
        // An exempt company is locked to AAM; otherwise the model's rate is prefill only.
        vat: company?.vatExempt ? "AAM" : l.vatRate !== undefined && (FORM_VAT_OPTIONS as string[]).includes(String(l.vatRate)) ? (String(l.vatRate) as VatCode) : fallbackVat,
      }))
    : [{ description: "", quantity: null, unit: "db", unitPrice: null, vat: fallbackVat }];

  const issueDate = input.issueDate ?? args.today;
  let dueDate: string;
  let dueDateSource: FormCardData["dueDateSource"];
  if (input.dueDate) {
    dueDate = input.dueDate;
    dueDateSource = "user";
  } else if (input.dueInDays !== undefined) {
    dueDate = addDays(issueDate, input.dueInDays);
    dueDateSource = "user";
  } else if (company?.defaultPaymentTermDays !== null && company?.defaultPaymentTermDays !== undefined) {
    dueDate = addDays(issueDate, company.defaultPaymentTermDays);
    dueDateSource = "account";
  } else {
    dueDate = addDays(issueDate, FORM_FALLBACK_TERM_DAYS);
    dueDateSource = "fallback";
  }

  const currency = input.currency ?? company?.defaultCurrency ?? "HUF";
  if (!options.currencies.includes(currency)) options.currencies.push(currency);

  const method = input.paymentMethod ?? company?.defaultPaymentMethod ?? "transfer";
  const paymentMethod = (["transfer", "cash", "card", "other"].includes(method) ? method : "transfer") as FormCardData["values"]["paymentMethod"];

  return {
    type: "form",
    kind: "invoiceDraft",
    formId: createId(),
    mode: args.mode ?? "create",
    ...(args.draftId ? { draftId: args.draftId } : {}),
    documentType: args.documentType,
    values: { partner: args.partner, lineItems, issueDate, dueDate, paymentMethod, currency },
    missing: args.missing,
    options,
    dueDateSource,
  };
}

/** The tool's own "missing" codes -> the form's field paths. */
export function toFormMissing(missing: string[], clientType?: "private_person" | "company"): string[] {
  const direct: Record<string, string> = {
    client: "partner",
    clientTaxNumber: clientType === "company" ? "partner.taxNumber" : "partner",
    clientZipCode: "partner.zipCode",
    clientCity: "partner.city",
    clientAddress: "partner.address",
    lineItems: "lineItems",
    dueDate: "dueDate",
  };
  return [...new Set(missing.map((m) => direct[m] ?? m.replace(/\.vatRate$/, ".vat")))];
}

/** What the model reads when a form is on screen: no field list, so it cannot turn it into a questionnaire. */
export const FORM_SHOWN_HINT = "A form is shown to the user. Reply with ONE short sentence. Do not list the fields.";
