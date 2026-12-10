// lib/analytics/invoice-props.ts
// The only facts about an issued document that analytics may keep: its kind,
// its VAT treatment class, whether it is in HUF, and how many lines it has.
// Never amounts, numbers, buyer or line text.
import type { PropsOf } from "@/lib/analytics/events";
import type { Invoice } from "@/lib/invoices/types";

type VatCase = NonNullable<PropsOf<"invoice_issued">["vatCase"]>;

export function invoiceIssuedProps(
  doc: Pick<Invoice, "documentType" | "currency" | "lineItems">,
): PropsOf<"invoice_issued"> {
  const cases = new Set((doc.lineItems ?? []).map((l) => String(l.vatCategory ?? "normal").toLowerCase()));
  const vatCase = (cases.size === 1 ? [...cases][0] : cases.size > 1 ? "mixed" : "normal") as VatCase;
  return {
    type: doc.documentType,
    vatCase,
    currencyIsHuf: (doc.currency ?? "HUF") === "HUF",
    lineCount: (doc.lineItems ?? []).length,
  };
}
