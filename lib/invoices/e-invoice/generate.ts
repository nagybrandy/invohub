// lib/invoices/e-invoice/generate.ts
// Loads what buildUblEInvoice needs for one of the user's invoices: the
// company profile (seller), the buyer-address snapshot (partner fallback for
// invoices issued before snapshots existed — same rule as the PDF, see
// lib/invoices/build-pdf-context.ts) and the referenced invoice number of a
// storno/helyesbítő.
import { getClientById } from "@/lib/clients/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import {
  buildUblEInvoice,
  eInvoiceFilename,
  type EInvoiceProblem,
  type EInvoiceSeller,
} from "@/lib/invoices/e-invoice/ubl";
import { getInvoiceById } from "@/lib/invoices/service";
import type { Invoice } from "@/lib/invoices/types";

export type GenerateEInvoiceResult =
  | { ok: true; xml: string; filename: string }
  | { ok: false; reason: "notFound" }
  | { ok: false; reason: "incomplete"; problems: EInvoiceProblem[] };

async function withBuyerAddress(userId: string, invoice: Invoice): Promise<Invoice> {
  const hasSnapshot =
    invoice.clientZipCode || invoice.clientCity || invoice.clientAddress || invoice.clientCountry;
  if (hasSnapshot || !invoice.clientId) return invoice;
  const partner = await getClientById(userId, invoice.clientId);
  if (!partner) return invoice;
  return {
    ...invoice,
    clientZipCode: partner.zipCode ?? undefined,
    clientCity: partner.city ?? undefined,
    clientAddress: partner.address ?? undefined,
    clientCountry: partner.country ?? undefined,
    clientEuVatNumber: invoice.clientEuVatNumber ?? partner.euVatNumber ?? undefined,
  };
}

export async function generateEInvoice(userId: string, invoiceId: string): Promise<GenerateEInvoiceResult> {
  const found = await getInvoiceById(userId, invoiceId);
  if (!found) return { ok: false, reason: "notFound" };

  const referencedId = found.modifiesInvoiceId ?? found.originalInvoiceId;
  const [company, invoice, referenced] = await Promise.all([
    getCompanyByUserId(userId),
    withBuyerAddress(userId, found),
    referencedId ? getInvoiceById(userId, referencedId) : Promise.resolve(null),
  ]);

  // Only the public profile fields — never the NAV secret columns.
  const seller: EInvoiceSeller = {
    name: company?.name ?? "",
    taxNumber: company?.taxNumber ?? undefined,
    euVatNumber: company?.euVatNumber ?? undefined,
    address: company?.address ?? undefined,
    city: company?.city ?? undefined,
    zipCode: company?.zipCode ?? undefined,
    country: company?.country ?? undefined,
    bankAccount: company?.bankAccount ?? undefined,
  };

  const result = buildUblEInvoice({
    invoice,
    seller,
    referencedInvoiceNumber: referenced?.invoiceNumber || undefined,
  });
  if (!result.ok) return { ok: false, reason: "incomplete", problems: result.problems };
  return { ok: true, xml: result.xml, filename: eInvoiceFilename(invoice.invoiceNumber) };
}
