// lib/webshop/default-deps.ts
// Wires processWebshopOrder to the real services.
import { getCompanyByUserId } from "@/lib/companies/service";
import { isCompanyProfileComplete } from "@/lib/companies/completeness";
import { companyDirectory } from "@/lib/company/directory";
import { lookupCompanyByTaxNumber } from "@/lib/company/lookup";
import { isNavProductionEnabled } from "@/lib/nav/environment";
import { createInvoiceFromPayload } from "@/lib/invoices/create-from-payload";
import { deleteDraftInvoiceById, finalizeInvoice, getInvoiceById, markInvoicePaid } from "@/lib/invoices/service";
import { autoSubmitToNavOnFinalize } from "@/lib/nav/auto-submit";
import type { ProcessDeps } from "@/lib/webshop/process-order";
import { deletePendingRefunds, listPendingRefunds, recordRefund, webshopStore } from "@/lib/webshop/store";

export function defaultProcessDeps(): ProcessDeps {
  return {
    store: webshopStore,
    now: () => new Date(),
    env: process.env,
    getCompany: getCompanyByUserId,
    isProfileComplete: (company) => isCompanyProfileComplete(company),
    // Never reach NAV production unless the server kill switch allows it.
    lookupTaxpayer: (taxNumber, company) =>
      lookupCompanyByTaxNumber(taxNumber, company, {
        directory: companyDirectory,
        allowProduction: isNavProductionEnabled(),
      }),
    createDraft: createInvoiceFromPayload,
    finalize: finalizeInvoice,
    markPaid: (userId, id, input) => markInvoicePaid(userId, id, input),
    autoSubmitNav: autoSubmitToNavOnFinalize,
    getInvoice: getInvoiceById,
    pendingRefunds: listPendingRefunds,
    applyPendingRefunds: async (link, connectionId, orderId, notices) => {
      const ids = notices.map((n) => n.refundId).slice(-20);
      await recordRefund(link.id, {
        refundState: "reported",
        refundPayload: { ...notices[notices.length - 1], refundIds: ids },
      });
      await deletePendingRefunds(connectionId, orderId);
    },
    deleteDraft: async (userId, id) => {
      await deleteDraftInvoiceById(userId, id);
    },
  };
}
