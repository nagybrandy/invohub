// lib/billing/webhook.ts
// Applies verified Stripe events to the subscription table. Idempotent via
// stripe_event (claim first; release the claim if handling fails so Stripe's
// retry is processed). The 7-day grace period is encoded as `pastDueSince`:
// the entitlement layer keeps the paid plan until PAYMENT_GRACE_DAYS passed.
import { isBillingInterval, isPaidPlanId, planIdFromStripePrice, type PlanId } from "@/lib/billing/plans";
import { claimStripeEvent, getSubscriptionByCustomer, releaseStripeEvent, saveSubscription, type SubscriptionPatch } from "@/lib/billing/store";
import { issueSubscriptionInvoice } from "@/lib/billing/subscription-invoice";

type Env = Record<string, string | undefined>;
// Loose structural view of the Stripe objects we read (the SDK is mocked in tests).
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type StripeEventLike = { id: string; type: string; created?: number; data: { object: Obj } };

export type HandleResult = "duplicate" | "ignored" | "processed";

const HANDLED = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
]);

const idOf = (v: unknown): string | null => (typeof v === "string" ? v : v && typeof (v as Obj).id === "string" ? (v as Obj).id : null);
const fromUnix = (s: unknown): Date | null => (typeof s === "number" ? new Date(s * 1000) : null);

export async function handleStripeEvent(event: StripeEventLike, options: { env?: Env } = {}): Promise<HandleResult> {
  const env = options.env ?? process.env;
  if (!(await claimStripeEvent(event.id, event.type))) return "duplicate";
  if (!HANDLED.has(event.type)) return "ignored";
  try {
    await apply(event, env);
    return "processed";
  } catch (error) {
    try {
      await releaseStripeEvent(event.id);
    } catch {
      /* the original error is the one worth surfacing */
    }
    throw error;
  }
}

async function apply(event: StripeEventLike, env: Env): Promise<void> {
  const obj = event.data.object;
  const eventAt = fromUnix(event.created) ?? new Date();

  switch (event.type) {
    case "checkout.session.completed": {
      const userId: string | undefined = obj.client_reference_id || obj.metadata?.userId;
      const customer = idOf(obj.customer);
      if (!userId || !customer) return;
      const patch: SubscriptionPatch = { stripeSubscriptionId: idOf(obj.subscription), status: "active", pastDueSince: null };
      if (isPaidPlanId(obj.metadata?.plan)) patch.plan = obj.metadata.plan;
      if (isBillingInterval(obj.metadata?.interval)) patch.interval = obj.metadata.interval;
      await saveSubscription(userId, customer, patch);
      return;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const customer = idOf(obj.customer);
      if (!customer) return;
      const existing = await getSubscriptionByCustomer(customer);
      const userId: string | undefined = existing?.userId ?? obj.metadata?.userId;
      if (!userId) return;

      if (event.type === "customer.subscription.deleted") {
        await saveSubscription(userId, customer, {
          stripeSubscriptionId: idOf(obj.id),
          plan: "free" satisfies PlanId,
          status: "canceled",
          cancelAtPeriodEnd: false,
          pastDueSince: null,
        });
        return;
      }

      const item = obj.items?.data?.[0];
      const status: string = obj.status;
      const patch: SubscriptionPatch = {
        stripeSubscriptionId: idOf(obj.id),
        status,
        cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end),
        currentPeriodEnd: fromUnix(item?.current_period_end ?? obj.current_period_end),
        pastDueSince: status === "past_due" ? (existing?.pastDueSince ?? eventAt) : null,
      };
      const mapped = planIdFromStripePrice(item?.price?.id, env);
      if (mapped) {
        patch.plan = mapped.plan;
        patch.interval = mapped.interval;
      }
      await saveSubscription(userId, customer, patch);
      return;
    }

    case "invoice.paid": {
      const customer = idOf(obj.customer);
      const existing = customer ? await getSubscriptionByCustomer(customer) : null;
      if (!customer || !existing) return;
      await saveSubscription(existing.userId, customer, { status: "active", pastDueSince: null });
      await issueSubscriptionInvoice({
        userId: existing.userId,
        stripeInvoiceId: obj.id,
        amountPaid: Number(obj.amount_paid ?? 0),
        currency: String(obj.currency ?? "huf"),
      });
      return;
    }

    case "invoice.payment_failed": {
      const customer = idOf(obj.customer);
      const existing = customer ? await getSubscriptionByCustomer(customer) : null;
      if (!customer || !existing) return;
      await saveSubscription(existing.userId, customer, { status: "past_due", pastDueSince: existing.pastDueSince ?? eventAt });
      return;
    }
  }
}
