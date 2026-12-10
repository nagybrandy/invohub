// lib/billing/subscription-invoice.ts
// Issues the Hungarian invoice for a paid InvoHub subscription fee. Stripe's
// own receipt is NOT a Hungarian invoice, so every paid Stripe invoice gets
// one from the operator, DigitalConto Kft. (lib/legal/provider.ts).
//
// Owner tax sign-off: 2026-12-10, project thread "Issue invoices for
// subscription fees". Tax rules live in subscription-invoice-build.ts.
//
// How it works:
// - The invoice is issued from an ordinary InvoHub account whose company
//   profile is DigitalConto Kft.: SUBSCRIPTION_INVOICE_ISSUER_USER_ID. Its
//   numbering, NAV mode and technical user are used as for any invoice.
//   Unset = jobs stay "pending" (nothing issued) until it is configured; the
//   daily cron then picks them up. The issuer's tax number must match the
//   provider's, so a misconfigured id can never invoice in someone else's name.
// - A Stripe TEST-mode payment is never issued from an issuer reporting to
//   NAV production ("skipped"); live payments are issued in any NAV mode.
// - Per job (one per Stripe invoice): claim (compare-and-set) -> draft (its id
//   persisted at once, so a retry resumes it instead of creating another) ->
//   finalize (number) -> NAV auto-submit -> mark paid by card -> e-mail the
//   invoice to the subscriber. Never throws into the webhook.
import { PROVIDER } from "@/lib/legal/provider";
import { buildSubscriptionInvoice, type BuildRefusal, type SubscriptionBuyer } from "@/lib/billing/subscription-invoice-build";
import type { SubscriptionInvoiceJobPatch, SubscriptionInvoiceJobRow } from "@/lib/billing/store";
import type { Company } from "@/lib/companies/service";
import type { ExternalInvoiceInput } from "@/lib/invoices/create-from-payload";
import type { FinalizeInvoiceResult } from "@/lib/invoices/service";
import type { Invoice } from "@/lib/invoices/types";
import type { NavAutoSubmitResult } from "@/lib/nav/auto-submit";

export type SubscriptionInvoiceInput = {
  userId: string;
  stripeInvoiceId: string;
  /** Minor units as Stripe reports them (HUF: two-decimal, 100 = 1 Ft). */
  amountPaid: number;
  currency: string;
};

type Env = Record<string, string | undefined>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;

export type IssueDeps = {
  env: Env;
  now: () => Date;
  store: {
    record: (input: SubscriptionInvoiceInput) => Promise<void>;
    get: (stripeInvoiceId: string) => Promise<SubscriptionInvoiceJobRow | null>;
    claim: (id: string, now: Date) => Promise<SubscriptionInvoiceJobRow | null>;
    update: (job: SubscriptionInvoiceJobRow, patch: SubscriptionInvoiceJobPatch) => Promise<boolean>;
    listRetryable: (now: Date) => Promise<SubscriptionInvoiceJobRow[]>;
  };
  retrieveStripeInvoice: (id: string) => Promise<Obj>;
  getCompany: (userId: string) => Promise<Company | null>;
  isProfileComplete: (company: Company | null) => boolean;
  getUserEmail: (userId: string) => Promise<string | null>;
  createDraft: (userId: string, input: ExternalInvoiceInput) => Promise<Invoice>;
  getInvoice: (userId: string, id: string) => Promise<Invoice | null>;
  finalize: (userId: string, id: string) => Promise<FinalizeInvoiceResult>;
  autoSubmitNav: (userId: string, before: Invoice | null, after: Invoice) => Promise<NavAutoSubmitResult | null>;
  markPaid: (userId: string, id: string, input: { paidAt: string; paymentMethod: "card" }) => Promise<Invoice | null>;
  sendEmail: (userId: string, invoiceId: string, to: string) => Promise<{ ok: boolean; error?: string }>;
};

export type ProcessOutcome =
  | { status: "issued"; invoiceId: string }
  | { status: "waiting"; reason: "issuerNotConfigured" }
  | { status: "busy" }
  | { status: "needs_review" | "skipped" | "failed"; reason: string };

/** The first 8 digits (törzsszám) of a Hungarian tax number. */
const taxBase = (taxNumber: string | null | undefined): string | null => {
  const digits = (taxNumber ?? "").replace(/\D/g, "");
  return digits.length >= 8 ? digits.slice(0, 8) : null;
};

const SKIP_REASONS: ReadonlySet<BuildRefusal> = new Set(["nothingPaid"]);

function issuerProblem(issuer: Company | null, deps: IssueDeps): string | null {
  if (!issuer) return "issuerNotFound";
  const expected = taxBase(PROVIDER.taxNumber);
  if (!expected || taxBase(issuer.taxNumber) !== expected) return "issuerMismatch";
  if (issuer.vatExempt) return "issuerVatExempt";
  if (!deps.isProfileComplete(issuer)) return "issuerProfileIncomplete";
  return null;
}

function toBuyer(company: Company | null): SubscriptionBuyer | null {
  if (!company) return null;
  return {
    name: company.name,
    taxNumber: company.taxNumber,
    euVatNumber: company.euVatNumber,
    zipCode: company.zipCode,
    city: company.city,
    address: company.address,
    country: company.country,
  };
}

const isIssued = (inv: Invoice) => inv.status !== "draft" && Boolean(inv.invoiceNumber);

export async function processSubscriptionInvoiceJob(job: SubscriptionInvoiceJobRow, deps: IssueDeps): Promise<ProcessOutcome> {
  const issuerId = deps.env.SUBSCRIPTION_INVOICE_ISSUER_USER_ID?.trim();
  if (!issuerId) return { status: "waiting", reason: "issuerNotConfigured" };

  const claimed = await deps.store.claim(job.id, deps.now());
  if (!claimed) return { status: "busy" };

  const stop = async (status: "needs_review" | "skipped" | "failed", reason: string): Promise<ProcessOutcome> => {
    await deps.store.update(claimed, { status, lastError: reason.slice(0, 500) });
    return { status, reason };
  };

  try {
    // A resumed job keeps the issuer it started with: its draft lives in that account.
    const owner = claimed.issuerUserId ?? issuerId;
    const issuer = await deps.getCompany(owner);
    const problem = issuerProblem(issuer, deps);
    if (problem) return await stop("failed", problem);

    const stripeInvoice = await deps.retrieveStripeInvoice(claimed.stripeInvoiceId);
    if (stripeInvoice.livemode !== true && issuer?.navEnvironment === "production") {
      return await stop("skipped", "testPaymentProductionIssuer");
    }

    let draft: Invoice | null = claimed.invoiceId ? await deps.getInvoice(owner, claimed.invoiceId) : null;
    let paidAt: string;
    if (draft) {
      const paidUnix = stripeInvoice.status_transitions?.paid_at;
      paidAt = new Date((typeof paidUnix === "number" ? paidUnix * 1000 : deps.now().getTime())).toISOString();
    } else {
      const built = buildSubscriptionInvoice({
        stripeInvoice,
        buyer: toBuyer(await deps.getCompany(claimed.userId)),
        env: deps.env,
      });
      if (!built.ok) return await stop(SKIP_REASONS.has(built.reason) ? "skipped" : "needs_review", built.reason);
      paidAt = built.paidAt;
      draft = await deps.createDraft(owner, built.input);
      // Persist the draft id IMMEDIATELY: a retry must resume it, never create a second one.
      if (!(await deps.store.update(claimed, { invoiceId: draft.id, issuerUserId: owner }))) {
        return { status: "busy" };
      }
    }

    let invoice = draft;
    let navNote: string | null = null;
    let finalizedNow = false;
    if (!isIssued(draft)) {
      const fin = await deps.finalize(owner, draft.id);
      if (!fin.ok) {
        if (fin.reason !== "not_draft") return await stop("failed", `finalize:${fin.reason}`);
        invoice = (await deps.getInvoice(owner, draft.id)) ?? draft;
      } else {
        invoice = fin.invoice;
        finalizedNow = true;
        const nav = await deps.autoSubmitNav(owner, draft, fin.invoice);
        if (nav && (nav.outcome === "failed" || nav.outcome === "rejected")) navNote = `nav:${nav.outcome}`;
      }
    }

    if (invoice.status !== "paid") {
      invoice = (await deps.markPaid(owner, invoice.id, { paidAt, paymentMethod: "card" })) ?? invoice;
    }

    if (finalizedNow) {
      try {
        const to = await deps.getUserEmail(claimed.userId);
        if (to) {
          const sent = await deps.sendEmail(owner, invoice.id, to);
          if (!sent.ok) console.error("[subscription-invoice] e-mail not sent", claimed.id, sent.error);
        }
      } catch (e) {
        console.error("[subscription-invoice] e-mail failed", claimed.id, e);
      }
    }

    await deps.store.update(claimed, { status: "issued", issuedAt: deps.now(), lastError: navNote });
    return { status: "issued", invoiceId: invoice.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error("[subscription-invoice]", claimed.id, error);
    try {
      return await stop("failed", message);
    } catch {
      return { status: "failed", reason: message };
    }
  }
}

/** Webhook seam (invoice.paid): record the job (idempotent per Stripe invoice), then try to issue it now. */
export async function issueSubscriptionInvoice(input: SubscriptionInvoiceInput, deps?: IssueDeps): Promise<void> {
  const d = deps ?? (await defaultDeps());
  await d.store.record(input);
  try {
    const job = await d.store.get(input.stripeInvoiceId);
    if (job) await processSubscriptionInvoiceJob(job, d);
  } catch (error) {
    // The job is recorded; the daily cron retries it. Subscription state must still sync.
    console.error("[subscription-invoice] processing deferred", input.stripeInvoiceId, error);
  }
}

export type RunResult = {
  processed: number;
  counts: Partial<Record<ProcessOutcome["status"], number>>;
  failures: { id: string; error: unknown }[];
};

/** Cron: (re)try pending, failed (below the attempt cap) and stale jobs. */
export async function runSubscriptionInvoiceJobs(deps?: IssueDeps): Promise<RunResult> {
  const d = deps ?? (await defaultDeps());
  const jobs = await d.store.listRetryable(d.now());
  const result: RunResult = { processed: 0, counts: {}, failures: [] };
  for (const job of jobs) {
    result.processed += 1;
    const outcome = await processSubscriptionInvoiceJob(job, d);
    result.counts[outcome.status] = (result.counts[outcome.status] ?? 0) + 1;
    if (outcome.status === "failed") result.failures.push({ id: job.id, error: new Error(outcome.reason) });
  }
  return result;
}

/** Real services, loaded lazily so tests of the pure flow never touch them. */
async function defaultDeps(): Promise<IssueDeps> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { defaultSubscriptionInvoiceDeps } = require("@/lib/billing/subscription-invoice-deps") as typeof import("@/lib/billing/subscription-invoice-deps");
  return defaultSubscriptionInvoiceDeps();
}
