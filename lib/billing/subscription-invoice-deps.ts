// lib/billing/subscription-invoice-deps.ts
// Wires lib/billing/subscription-invoice.ts to the real services.
import {
  claimSubscriptionInvoiceJob,
  getSubscriptionInvoiceJob,
  getUserEmail,
  listRetryableSubscriptionInvoiceJobs,
  recordSubscriptionInvoiceJob,
  updateClaimedSubscriptionInvoiceJob,
} from "@/lib/billing/store";
import { getStripe } from "@/lib/billing/stripe-client";
import type { IssueDeps } from "@/lib/billing/subscription-invoice";
import { isCompanyProfileComplete } from "@/lib/companies/completeness";
import { getCompanyByUserId } from "@/lib/companies/service";
import { createInvoiceFromPayload } from "@/lib/invoices/create-from-payload";
import { sendInvoiceNotificationEmail } from "@/lib/invoices/send-invoice-email";
import { finalizeInvoice, getInvoiceById, markInvoicePaid } from "@/lib/invoices/service";
import { autoSubmitToNavOnFinalize } from "@/lib/nav/auto-submit";

export function defaultSubscriptionInvoiceDeps(): IssueDeps {
  return {
    env: process.env,
    now: () => new Date(),
    store: {
      record: recordSubscriptionInvoiceJob,
      get: getSubscriptionInvoiceJob,
      claim: claimSubscriptionInvoiceJob,
      update: updateClaimedSubscriptionInvoiceJob,
      listRetryable: (now) => listRetryableSubscriptionInvoiceJobs(now),
    },
    retrieveStripeInvoice: async (id) => {
      const invoices = getStripe().invoices;
      if (!invoices) throw new Error("Stripe invoices API unavailable");
      return invoices.retrieve(id);
    },
    getCompany: getCompanyByUserId,
    isProfileComplete: (company) => isCompanyProfileComplete(company),
    getUserEmail,
    createDraft: (userId, input) => createInvoiceFromPayload(userId, input),
    getInvoice: getInvoiceById,
    finalize: finalizeInvoice,
    autoSubmitNav: autoSubmitToNavOnFinalize,
    markPaid: (userId, id, input) => markInvoicePaid(userId, id, input),
    // markSent false: the invoice is already finalized; only the e-mail goes out.
    sendEmail: (userId, invoiceId, to) => sendInvoiceNotificationEmail(userId, invoiceId, { to, markSent: false }),
  };
}
