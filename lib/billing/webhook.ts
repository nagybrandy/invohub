// lib/billing/webhook.ts
// Applies verified Stripe events to the subscription table.
//
// - Idempotent via stripe_event: claim first, mark completed after handling;
//   release the claim if handling fails so Stripe's retry is processed. A claim
//   that never completed (crash) is reclaimable after 5 minutes (store.ts).
// - Order-independent: Stripe does not guarantee delivery order, so on every
//   subscription-affecting event we RE-FETCH the subscription and write its
//   CURRENT state, never the (possibly stale) event payload. Events about a
//   subscription that is not the account's stored current live one are ignored.
// - The 7-day grace period is `pastDueSince`: the entitlement layer keeps the
//   paid plan until PAYMENT_GRACE_DAYS passed.
import { track } from "@/lib/analytics/track";
import { isBillingInterval, isPaidPlanId, planIdFromStripePrice } from "@/lib/billing/plans";
import {
  claimStripeEvent,
  completeStripeEvent,
  getSubscriptionByCustomer,
  releaseStripeEvent,
  saveSubscription,
  type SubscriptionPatch,
  type SubscriptionRow,
} from "@/lib/billing/store";
import { getStripe } from "@/lib/billing/stripe-client";
import { createNotificationOnce } from "@/lib/notifications/service";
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

/** Stripe statuses after which a subscription is over for good. */
const ENDED = new Set(["canceled", "incomplete_expired"]);
/** A stored subscription in one of these states no longer blocks a different one from taking over. */
const NOT_LIVE = new Set(["canceled", "incomplete_expired", "incomplete"]);

const idOf = (v: unknown): string | null => (typeof v === "string" ? v : v && typeof (v as Obj).id === "string" ? (v as Obj).id : null);
const fromUnix = (s: unknown): Date | null => (typeof s === "number" ? new Date(s * 1000) : null);

/** The subscription an invoice belongs to (classic field, or the newer parent block). */
const invoiceSubscriptionId = (inv: Obj): string | null => idOf(inv.subscription) ?? idOf(inv.parent?.subscription_details?.subscription);

export async function handleStripeEvent(event: StripeEventLike, options: { env?: Env } = {}): Promise<HandleResult> {
  const env = options.env ?? process.env;
  if (!(await claimStripeEvent(event.id, event.type))) return "duplicate";
  try {
    if (HANDLED.has(event.type)) await apply(event, env);
    await completeStripeEvent(event.id);
    return HANDLED.has(event.type) ? "processed" : "ignored";
  } catch (error) {
    try {
      await releaseStripeEvent(event.id);
    } catch {
      /* the original error is the one worth surfacing */
    }
    throw error;
  }
}

/** Is `subId` allowed to write the account's state, given what is stored? */
function ownsAccount(existing: SubscriptionRow | null, subId: string): boolean {
  if (!existing?.stripeSubscriptionId || existing.stripeSubscriptionId === subId) return true;
  return NOT_LIVE.has(existing.status);
}

/**
 * A second live subscription arrived for an account that already has one (two
 * tabs, double click): never overwrite silently. Log it and tell the owner so
 * the extra one gets refunded/cancelled in Stripe. Best effort: a notification
 * failure must not fail the webhook.
 */
async function flagDuplicate(existing: SubscriptionRow | null, subId: string, status: string | undefined): Promise<void> {
  if (!existing || (status && ENDED.has(status))) return;
  console.error(`[billing] duplicate subscription ${subId} for account ${existing.userId} (current ${existing.stripeSubscriptionId})`);
  try {
    await createNotificationOnce(existing.userId, {
      type: "system",
      title: "Duplikált előfizetés – ellenőrizd a Stripe-ban",
      body: `Egy második előfizetés (${subId}) érkezett a fiókhoz, amelynek már van aktív előfizetése. Mondd le vagy térítsd vissza a Stripe-ban.`,
      href: "/settings/subscription",
      referenceKey: `dup-sub:${subId}`,
    });
  } catch (e) {
    console.error("[billing] could not create the duplicate-subscription notification", e);
  }
}

/** Write the CURRENT state of a Stripe subscription onto the account. */
async function syncFromSubscription(userId: string, customer: string, sub: Obj, existing: SubscriptionRow | null, eventAt: Date, env: Env): Promise<void> {
  const status: string = sub.status;
  const ended = ENDED.has(status);
  const item = sub.items?.data?.[0];
  const patch: SubscriptionPatch = {
    stripeSubscriptionId: idOf(sub.id),
    status,
    cancelAtPeriodEnd: ended ? false : Boolean(sub.cancel_at_period_end),
    currentPeriodEnd: fromUnix(item?.current_period_end ?? sub.current_period_end),
    pastDueSince: status === "past_due" ? (existing?.pastDueSince ?? eventAt) : null,
  };
  if (ended) {
    patch.plan = "free";
  } else {
    const mapped = planIdFromStripePrice(item?.price?.id, env);
    if (mapped) {
      patch.plan = mapped.plan;
      patch.interval = mapped.interval;
    }
  }
  await saveSubscription(userId, customer, patch);
}

async function apply(event: StripeEventLike, env: Env): Promise<void> {
  const obj = event.data.object;
  const eventAt = fromUnix(event.created) ?? new Date();

  switch (event.type) {
    case "checkout.session.completed": {
      const userId: string | undefined = obj.client_reference_id || obj.metadata?.userId;
      const customer = idOf(obj.customer);
      const subId = idOf(obj.subscription);
      if (!userId || !customer || !subId) return;
      const existing = await getSubscriptionByCustomer(customer);
      if (!ownsAccount(existing, subId)) {
        await flagDuplicate(existing, subId, undefined);
        return;
      }
      const current = await getStripe().subscriptions.retrieve(subId);
      await syncFromSubscription(userId, customer, current, existing, eventAt, env);
      // If the price is not one of ours (env not set), fall back to what the person picked at checkout.
      const priceKnown = Boolean(planIdFromStripePrice(current.items?.data?.[0]?.price?.id, env));
      if (!priceKnown && !ENDED.has(current.status) && isPaidPlanId(obj.metadata?.plan)) {
        await saveSubscription(userId, customer, {
          plan: obj.metadata.plan,
          ...(isBillingInterval(obj.metadata?.interval) ? { interval: obj.metadata.interval } : {}),
        });
      }
      if (!ENDED.has(current.status)) {
        const picked = planIdFromStripePrice(current.items?.data?.[0]?.price?.id, env);
        const plan = picked?.plan ?? (isPaidPlanId(obj.metadata?.plan) ? obj.metadata.plan : undefined);
        const interval = picked?.interval ?? (isBillingInterval(obj.metadata?.interval) ? obj.metadata.interval : undefined);
        await track("subscription_started", { userId, platform: "server" }, { plan, interval });
      }
      return;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const customer = idOf(obj.customer);
      const subId = idOf(obj.id);
      if (!customer || !subId) return;
      const existing = await getSubscriptionByCustomer(customer);
      const userId: string | undefined = existing?.userId ?? obj.metadata?.userId;
      if (!userId) return;
      if (!ownsAccount(existing, subId)) {
        await flagDuplicate(existing, subId, obj.status);
        return;
      }
      const current = await getStripe().subscriptions.retrieve(subId);
      await syncFromSubscription(userId, customer, current, existing, eventAt, env);
      return;
    }

    case "customer.subscription.deleted": {
      const customer = idOf(obj.customer);
      const subId = idOf(obj.id);
      if (!customer || !subId) return;
      const existing = await getSubscriptionByCustomer(customer);
      const userId: string | undefined = existing?.userId ?? obj.metadata?.userId;
      // A deletion of some other (older) subscription must not end the current plan.
      if (!userId || (existing?.stripeSubscriptionId && existing.stripeSubscriptionId !== subId)) return;
      await saveSubscription(userId, customer, {
        stripeSubscriptionId: subId,
        plan: "free",
        status: "canceled",
        cancelAtPeriodEnd: false,
        pastDueSince: null,
      });
      await track("subscription_canceled", { userId, platform: "server" });
      return;
    }

    case "invoice.paid":
    case "invoice.payment_failed": {
      const customer = idOf(obj.customer);
      const existing = customer ? await getSubscriptionByCustomer(customer) : null;
      if (!customer || !existing) return;
      const subId = invoiceSubscriptionId(obj);
      if (subId && ownsAccount(existing, subId)) {
        const current = await getStripe().subscriptions.retrieve(subId);
        await syncFromSubscription(existing.userId, customer, current, existing, eventAt, env);
      }
      if (event.type === "invoice.payment_failed") {
        await track("payment_failed", { userId: existing.userId, platform: "server" });
      }
      if (event.type === "invoice.paid") {
        // Money was received whichever subscription it was for: it needs a Hungarian invoice.
        await issueSubscriptionInvoice({
          userId: existing.userId,
          stripeInvoiceId: obj.id,
          amountPaid: Number(obj.amount_paid ?? 0),
          currency: String(obj.currency ?? "huf"),
        });
      }
      return;
    }
  }
}
