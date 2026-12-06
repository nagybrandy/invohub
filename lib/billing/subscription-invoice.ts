// lib/billing/subscription-invoice.ts
// Seam for the Hungarian invoice of a subscription fee. Stripe's own receipt
// is NOT a Hungarian invoice, so every paid Stripe invoice needs one from the
// InvoHub operator. This only RECORDS a pending job; it issues nothing.
//
// TODO(owner-decision + tax sign-off): which operator company issues these,
// from which InvoHub account, the VAT treatment (27% domestic; EU business
// customers: reverse charge with VIES check), NAV submission and delivery.
// Until decided, jobs stay "pending" and nobody is invoiced automatically.
import { recordSubscriptionInvoiceJob } from "@/lib/billing/store";

export type SubscriptionInvoiceInput = {
  userId: string;
  stripeInvoiceId: string;
  /** Minor units as Stripe reports them (HUF has no minor-unit scaling in the job; stored verbatim). */
  amountPaid: number;
  currency: string;
};

export async function issueSubscriptionInvoice(input: SubscriptionInvoiceInput): Promise<void> {
  await recordSubscriptionInvoiceJob(input);
}
