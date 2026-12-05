// lib/webshop/default-deps.ts
// Wires processWebshopOrder to the real services.
import { getCompanyByUserId } from "@/lib/companies/service";
import { isCompanyProfileComplete } from "@/lib/companies/completeness";
import { lookupCompanyCached } from "@/lib/company/lookup-server";
import { createInvoiceFromPayload } from "@/lib/invoices/create-from-payload";
import { finalizeInvoice, getInvoiceById, markInvoicePaid } from "@/lib/invoices/service";
import { autoSubmitToNavOnFinalize } from "@/lib/nav/auto-submit";
import type { ProcessDeps } from "@/lib/webshop/process-order";
import { webshopStore } from "@/lib/webshop/store";

export function defaultProcessDeps(): ProcessDeps {
  return {
    store: webshopStore,
    now: () => new Date(),
    env: process.env,
    getCompany: getCompanyByUserId,
    isProfileComplete: (company) => isCompanyProfileComplete(company),
    lookupTaxpayer: lookupCompanyCached,
    createDraft: createInvoiceFromPayload,
    finalize: finalizeInvoice,
    markPaid: (userId, id, input) => markInvoicePaid(userId, id, input),
    autoSubmitNav: autoSubmitToNavOnFinalize,
    getInvoice: getInvoiceById,
  };
}
