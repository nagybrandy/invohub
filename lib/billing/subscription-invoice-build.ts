// lib/billing/subscription-invoice-build.ts
// Pure: one paid Stripe invoice (an InvoHub subscription fee) -> the DRAFT
// Hungarian invoice the operator issues to the subscriber. No I/O.
//
// Tax rules (owner tax sign-off 2026-12-10, project thread "Issue invoices
// for subscription fees"):
// - Plan prices are NET; 27% ÁFA comes on top (lib/billing/plans.ts). What
//   Stripe charged is the GROSS, so the net is derived back from it and the
//   invoice gross equals the money received to the forint.
// - Only domestic (HU) buyers are invoiced automatically. A foreign buyer
//   (EU reverse charge with a VIES check, or a third country) needs a human:
//   reason "foreignBuyer", the job waits for review.
// - Teljesítés date = the day the card payment succeeded (Budapest time).
//   The fee is paid in advance, before the period ends and before the invoice
//   is issued (Áfa tv. 58. § (1a) / 59. §). TODO(tax-review): confirm against
//   the current Áfa tv. text on njt.hu (not reachable from the build cloud).
// - Paid by card (Stripe), so the invoice is issued as paid.
import { budapestDateKey } from "@/lib/dates/budapest";
import type { ExternalInvoiceInput } from "@/lib/invoices/create-from-payload";
import { planIdFromStripePrice, type BillingInterval, type PaidPlanId } from "@/lib/billing/plans";

/** The subscriber as the buyer — from their InvoHub company profile. */
export type SubscriptionBuyer = {
  name: string;
  taxNumber?: string;
  euVatNumber?: string;
  zipCode?: string;
  city?: string;
  address?: string;
  country?: string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;

export type BuildRefusal = "nothingPaid" | "unsupportedCurrency" | "notPaid" | "foreignBuyer" | "buyerIncomplete";

export type BuildResult =
  | { ok: true; input: ExternalInvoiceInput; paidAt: string }
  | { ok: false; reason: BuildRefusal };

export const SUBSCRIPTION_VAT_RATE = 27 as const;

const PLAN_NAMES: Record<PaidPlanId, string> = { alap: "Alap", pro: "Pro", uzlet: "Üzlet" };
const INTERVAL_NAMES: Record<BillingInterval, { label: string; unit: string }> = {
  monthly: { label: "havi", unit: "hó" },
  yearly: { label: "éves", unit: "év" },
};

/**
 * The whole-forint net whose 27% gross rounds to exactly `gross`. Rounding
 * net*1.27 skips no integer for steps of 1.27, but guard anyway: the nearest
 * candidate wins if no exact one exists.
 */
export function netFromGross(gross: number): number {
  const guess = Math.round(gross / 1.27);
  for (const n of [guess, guess - 1, guess + 1, guess - 2, guess + 2]) {
    if (n >= 0 && Math.round(n * 1.27) === gross) return n;
  }
  return guess;
}

const filled = (v: string | undefined | null): v is string => typeof v === "string" && v.trim().length > 0;

const dotted = (key: string) => `${key.replace(/-/g, ".")}.`;

function linePrice(line: Obj | undefined): string | null {
  if (!line) return null;
  const p = line.pricing?.price_details?.price ?? line.price;
  if (typeof p === "string") return p;
  if (p && typeof p.id === "string") return p.id;
  return null;
}

function isHungary(country: string | undefined): boolean {
  if (!filled(country)) return true;
  const c = country.trim().toLowerCase();
  return c === "hu" || c === "hun" || c === "magyarország" || c === "hungary";
}

export function buildSubscriptionInvoice(args: {
  stripeInvoice: Obj;
  buyer: SubscriptionBuyer | null;
  env?: Record<string, string | undefined>;
}): BuildResult {
  const { stripeInvoice: inv, buyer } = args;
  const env = args.env ?? process.env;

  if (String(inv.currency ?? "").toLowerCase() !== "huf") return { ok: false, reason: "unsupportedCurrency" };
  // Stripe reports HUF in two-decimal units (100 = 1 Ft); plan prices are whole forints.
  const gross = Math.round(Number(inv.amount_paid ?? 0) / 100);
  if (!(gross > 0)) return { ok: false, reason: "nothingPaid" };
  const paidUnix = inv.status_transitions?.paid_at;
  if (typeof paidUnix !== "number") return { ok: false, reason: "notPaid" };

  if (!buyer || !filled(buyer.name) || !filled(buyer.zipCode) || !filled(buyer.city) || !filled(buyer.address)) {
    return { ok: false, reason: "buyerIncomplete" };
  }
  if (!isHungary(buyer.country)) return { ok: false, reason: "foreignBuyer" };

  const paidAt = new Date(paidUnix * 1000);
  const paidDay = budapestDateKey(paidAt);

  const line: Obj | undefined = inv.lines?.data?.[0];
  const plan = planIdFromStripePrice(linePrice(line), env);
  const period = line?.period;
  const periodText =
    typeof period?.start === "number" && typeof period?.end === "number"
      ? `, ${dotted(budapestDateKey(new Date(period.start * 1000))).slice(0, -1)}–${dotted(budapestDateKey(new Date(period.end * 1000)))}`
      : "";
  const interval = plan ? INTERVAL_NAMES[plan.interval] : null;
  const description = plan && interval
    ? `InvoHub ${PLAN_NAMES[plan.plan]} előfizetés (${interval.label})${periodText}`
    : "InvoHub előfizetési díj";

  const input: ExternalInvoiceInput = {
    documentType: "invoice",
    status: "draft",
    currency: "HUF",
    clientName: buyer.name.trim(),
    clientTaxNumber: filled(buyer.taxNumber) ? buyer.taxNumber.trim() : undefined,
    clientEuVatNumber: filled(buyer.euVatNumber) ? buyer.euVatNumber.trim() : undefined,
    clientZipCode: buyer.zipCode.trim(),
    clientCity: buyer.city.trim(),
    clientAddress: buyer.address.trim(),
    clientCountry: "HU",
    fulfillmentDate: paidDay,
    dueDate: paidDay,
    paymentMethod: "card",
    lineItems: [
      {
        description,
        quantity: 1,
        unit: interval?.unit ?? "db",
        unitPrice: netFromGross(gross),
        vatRate: SUBSCRIPTION_VAT_RATE,
        vatCategory: "normal",
      },
    ],
    notes: `Az előfizetési díj bankkártyával kiegyenlítve (Stripe, ${String(inv.id)}).`,
  };
  return { ok: true, input, paidAt: paidAt.toISOString() };
}
