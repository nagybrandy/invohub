// lib/webshop/process-order.ts
// Orchestrates one webshop order: claim (permanent idempotency) -> optional
// NAV adószám lookup -> pure mapper -> DRAFT invoice -> pure decision ->
// optional finalize behind WEBSHOP_AUTO_FINALIZE_ENABLED. All I/O is injected
// so the flow is unit-testable with `@/db` mocked.
//
// TODO(owner-decision): auto-finalize is tax-gated (it triggers NAV
// auto-submit). Prepaid-order teljesítés date, orderSnapshot retention and
// EU-consumer orders stay drafts until the owner signs off (see decide.ts).
//
// TODO(partner-autosave): finalized webshop invoices should auto-save their
// buyer through upsertInvoice once the partner-autosave branch lands. This
// module must not write to `client` itself - hook point is `afterFinalize`.
import type { ExternalInvoiceInput } from "@/lib/invoices/create-from-payload";
import type { Invoice } from "@/lib/invoices/types";
import type { FinalizeInvoiceResult } from "@/lib/invoices/service";
import type { NavAutoSubmitResult } from "@/lib/nav/auto-submit";
import type { CompanyLookupResult } from "@/lib/company/lookup";
import type { Company } from "@/lib/companies/service";
import { autoFinalizeGateOpen, decideOrder } from "@/lib/webshop/decide";
import { parseHuTaxNumber } from "@/lib/webshop/hu-tax-number";
import { budapestDate, orderToInvoice } from "@/lib/webshop/order-to-invoice";
import type { ConnectionRecord, LinkRecord, WebshopStore } from "@/lib/webshop/store-types";
import type { ReviewReason, TaxpayerCheck, WebshopOrderV1 } from "@/lib/webshop/types";

export type ProcessDeps = {
  store: WebshopStore;
  now: () => Date;
  env: Record<string, string | undefined>;
  getCompany: (userId: string) => Promise<Company | null>;
  isProfileComplete: (company: Company | null) => boolean;
  lookupTaxpayer: (taxNumber: string, company: Company | null) => Promise<CompanyLookupResult | null>;
  createDraft: (userId: string, input: ExternalInvoiceInput) => Promise<Invoice>;
  finalize: (userId: string, id: string) => Promise<FinalizeInvoiceResult>;
  markPaid: (userId: string, id: string, input: { paidAt: string }) => Promise<Invoice | null>;
  autoSubmitNav: (userId: string, before: Invoice | null, after: Invoice) => Promise<NavAutoSubmitResult | null>;
  getInvoice: (userId: string, id: string) => Promise<Invoice | null>;
  /** Removes a draft this request created but then lost the claim for (orphan cleanup). */
  deleteDraft: (userId: string, id: string) => Promise<void>;
  /** Refund notices that reached InvoHub before this order did (parked, not yet applied). */
  pendingRefunds?: (connectionId: string, orderId: string) => Promise<{ refundId: string }[]>;
  /** Applies parked notices to the created link (records refundState) and removes them. */
  applyPendingRefunds?: (link: LinkRecord, connectionId: string, orderId: string, notices: { refundId: string }[]) => Promise<void>;
  /** Hook for partner auto-save (see TODO above). */
  afterFinalize?: (userId: string, invoice: Invoice) => Promise<void>;
};

export type ProcessResult = { status: number; body: unknown; headers?: Record<string, string> };

/** Trusted app origin (never the request Host header). */
export function webshopReviewUrl(env: Record<string, string | undefined>): string {
  const base = (env.BETTER_AUTH_URL?.trim() || env.EXPO_PUBLIC_AUTH_BASE_URL?.trim() || "https://www.invohub.hu").replace(/\/+$/, "");
  return `${base}/invoices/webshop`;
}

export const STALE_CLAIM_MS = 2 * 60_000;
const LOOKUP_TIMEOUT_MS = 5_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

async function resolveTaxpayer(
  order: WebshopOrderV1,
  company: Company | null,
  deps: ProcessDeps
): Promise<TaxpayerCheck | null> {
  const { buyer } = order;
  const typed = buyer.taxNumber?.trim();
  // Private persons are never looked up; only a locally valid HU adószám costs a NAV call.
  if (!typed || buyer.euVatNumber?.trim()) return null;
  const parsed = parseHuTaxNumber(typed);
  if (!parsed.ok) return null;
  try {
    const found = await withTimeout(deps.lookupTaxpayer(parsed.normalized, company), LOOKUP_TIMEOUT_MS);
    // An empty name is the demo-mode placeholder, not a positive answer.
    if (!found || !found.name?.trim()) return null;
    return {
      status: "valid",
      name: found.name,
      zipCode: found.zipCode,
      city: found.city,
      address: found.address,
      country: found.country,
      incorporation: found.incorporation,
    };
  } catch {
    return null;
  }
}

function invoiceSummary(inv: Pick<Invoice, "id" | "invoiceNumber" | "status"> & Partial<Invoice>, grossTotal: number | null) {
  const numbered = !!inv.invoiceNumber;
  return {
    id: inv.id,
    number: numbered ? inv.invoiceNumber : null,
    status: inv.status,
    currency: inv.currency ?? null,
    grossTotal,
    // TODO(W1c-b): PDF/status endpoints are a later slice; no path is advertised until they exist.
    pdfPath: null as string | null,
  };
}

async function duplicateResult(link: LinkRecord, order: WebshopOrderV1, deps: ProcessDeps): Promise<ProcessResult> {
  const inv = link.invoiceId ? await deps.getInvoice(link.userId, link.invoiceId) : null;
  const outcome = link.state === "finalized" ? "finalized" : link.state === "discarded" ? "discarded" : "draft";
  return {
    status: 200,
    body: {
      outcome,
      duplicate: true,
      wouldBe: null,
      order: { id: order.order.id, number: order.order.number ?? null },
      invoice:
        outcome === "discarded" || !link.invoiceId
          ? null
          : inv
            ? invoiceSummary(inv, link.orderTotal ? Number(link.orderTotal) : null)
            : { id: link.invoiceId },
      reasons: link.reasons,
    },
  };
}

export async function processWebshopOrder(
  connection: ConnectionRecord,
  order: WebshopOrderV1,
  deps: ProcessDeps
): Promise<ProcessResult> {
  const now = deps.now();
  const today = budapestDate(now.toISOString());
  const { store } = deps;
  const company = await deps.getCompany(connection.userId);
  const isLive = order.mode === "live";

  await store.touchConnection(connection.id, { mode: order.mode, now });

  const gate = autoFinalizeGateOpen(deps.env) && connection.settings.autoFinalize !== false;
  const mapCtx = (taxpayer: TaxpayerCheck | null) => ({
    seller: { vatExempt: company?.vatExempt ?? false },
    taxpayer,
    today,
    connection: { paymentTermDays: connection.settings.paymentTermDays ?? 8 },
  });

  // ---- Dry run: nothing written, no number, no NAV ---------------------
  if (!isLive) {
    const taxpayer = null; // NAV lookup skipped in test mode
    const mapped = orderToInvoice(order, mapCtx(taxpayer));
    const decision = decideOrder(order, mapped, {
      autoFinalizeEnabled: gate,
      sellerProfileComplete: deps.isProfileComplete(company),
      today,
      connectionCreatedAt: connection.createdAt,
      exchangeRateKnown: order.order.currency === "HUF", // rate is not fetched in a dry run
    });
    return {
      status: 200,
      body: {
        outcome: "dryRun",
        duplicate: false,
        wouldBe: decision.outcome === "finalize" ? "finalized" : "draft",
        order: { id: order.order.id, number: order.order.number ?? null },
        invoice: null,
        reasons: decision.reasons,
      },
    };
  }

  // ---- Claim (permanent idempotency on connection + order id) ----------
  // Ownership token = claimedAt: every later write is a compare-and-set on it,
  // so a stale owner can never delete or overwrite a newer owner's claim.
  const inProgress = (): ProcessResult => ({
    status: 409,
    headers: { "Retry-After": "5" },
    body: { error: "Order is already being processed.", code: "orderInProgress" },
  });
  let forceDraft = false;
  let owned: LinkRecord | null = await store.claim(connection.id, connection.userId, order.order.id, order.order.number, now);
  if (!owned) {
    const existing = await store.findLink(connection.id, order.order.id);
    if (!existing) throw new Error("webshop order claim vanished");
    if (existing.state === "processing") {
      // Takeover when the claim is stale, or when its owner recorded a failure
      // (nobody is running it). Either way a created draft is resumed, not re-created.
      const age = now.getTime() - Date.parse(existing.claimedAt);
      if (age < STALE_CLAIM_MS && !existing.lastError) return inProgress();
      owned = await store.takeOverClaim(existing, now);
      if (!owned) return inProgress();
    } else if (existing.state === "discarded" && order.force === true) {
      // The plugin's manual "Számla készítése": reopen as a draft, never auto-finalized.
      owned = await store.takeOverClaim(existing, now);
      if (!owned) return inProgress();
      forceDraft = true;
    } else {
      return duplicateResult(existing, order, deps);
    }
  }
  let link: LinkRecord = owned;
  const userId = connection.userId;

  try {
    const taxpayer = await resolveTaxpayer(order, company, deps);
    const mapped = orderToInvoice(order, mapCtx(taxpayer));

    // Resume from the persisted invoice when a previous owner got past createDraft.
    let draft: Invoice | null = link.invoiceId ? await deps.getInvoice(userId, link.invoiceId) : null;
    if (!draft) {
      // Always a draft first; finalize is a separate, gated step.
      const input: ExternalInvoiceInput = {
        ...mapped.invoice,
        status: "draft",
        clientName: mapped.invoice.clientName || "Webshop vásárló",
      };
      const created = await deps.createDraft(userId, input);
      // Persist the invoice id IMMEDIATELY; from here on the claim is never released.
      if (!(await store.attachInvoice(link, created.id))) {
        // We lost the claim while creating (stale takeover): drop our orphan, touch nothing else.
        await deps.deleteDraft(userId, created.id).catch(() => undefined);
        return inProgress();
      }
      draft = created;
    }

    try {
      const alreadyIssued = draft.status !== "draft";
      // A refund/cancel that arrived first (parked, or recorded on this link while it was
      // processing) keeps the order a draft and flags it: never auto-finalize a refunded order.
      const parked = deps.pendingRefunds ? await deps.pendingRefunds(connection.id, order.order.id) : [];
      const fresh = await store.findLink(connection.id, order.order.id);
      const refundedEarly = !alreadyIssued && (parked.length > 0 || fresh?.refundState === "reported");
      const exchangeRateKnown = order.order.currency === "HUF" || (draft.exchangeRate ?? 0) > 0;
      const decision = decideOrder(order, mapped, {
        autoFinalizeEnabled: gate && !forceDraft,
        sellerProfileComplete: deps.isProfileComplete(company),
        today,
        connectionCreatedAt: connection.createdAt,
        exchangeRateKnown,
      });

      let reasons: ReviewReason[] = decision.reasons;
      if (refundedEarly && !reasons.some((r) => r.code === "orderRefunded")) {
        reasons = [...reasons, { code: "orderRefunded", blocking: false }];
      }
      let invoice: Invoice = draft;
      let state: "finalized" | "draft" = "draft";
      let nav: NavAutoSubmitResult | null = null;
      const paidIso = mapped.markPaidAt ? order.order.paidAt : null;

      if (alreadyIssued) {
        // A previous attempt already finalized it (resume): never finalize twice.
        state = "finalized";
        reasons = [];
      } else if (decision.outcome === "finalize" && !refundedEarly) {
        const fin = await deps.finalize(userId, draft.id);
        if (fin.ok) {
          invoice = fin.invoice;
          state = "finalized";
          nav = await deps.autoSubmitNav(userId, draft, fin.invoice);
          if (deps.afterFinalize) await deps.afterFinalize(userId, fin.invoice);
        } else if (fin.reason === "company_profile_incomplete") {
          reasons = [{ code: "companyProfileIncomplete", blocking: true }];
        } else if (fin.reason === "buyer_address_missing") {
          reasons = [{ code: "missingAddress", blocking: true }];
        } else if (fin.reason === "not_draft") {
          // Raced with another finalize: treat as issued.
          invoice = (await deps.getInvoice(userId, draft.id)) ?? draft;
          state = "finalized";
          reasons = [];
        } else {
          reasons = [{ code: "unsupportedOrder", blocking: true }];
        }
      }

      if (state === "finalized" && paidIso && invoice.status !== "paid") {
        invoice = (await deps.markPaid(userId, draft.id, { paidAt: paidIso })) ?? invoice;
      }

      const completed = await store.complete(link, {
        state,
        invoiceId: draft.id,
        reasons,
        orderSnapshot: order,
        orderTotal: order.order.total,
        currency: order.order.currency,
        paidAt: order.order.paidAt ? new Date(order.order.paidAt) : null,
      });
      if (!completed) return inProgress(); // a newer owner took over; it finishes the job
      if (parked.length > 0 && deps.applyPendingRefunds) await deps.applyPendingRefunds(link, connection.id, order.order.id, parked);
      await store.touchConnection(connection.id, { mode: order.mode, now, orderReceived: true });

      return {
        status: 201,
        body: {
          outcome: state,
          duplicate: false,
          wouldBe: null,
          order: { id: order.order.id, number: order.order.number ?? null },
          invoice: { ...invoiceSummary(invoice, mapped.grossTotal), nav: nav ? { status: nav.submission?.status ?? null } : null },
          reasons,
          ...(state === "draft" ? { reviewUrl: webshopReviewUrl(deps.env) } : {}),
        },
      };
    } catch (error) {
      // The invoice exists: keep the claim, record the failure, let the retry resume.
      await store
        .recordError(link, error instanceof Error ? error.message.slice(0, 500) : "unknown error")
        .catch(() => false);
      throw error;
    }
  } catch (error) {
    // No invoice was created yet (release is a no-op once invoice_id is set or ownership moved).
    await store.release(link).catch(() => undefined);
    throw error;
  }
}
