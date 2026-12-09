// lib/invoices/storno-handler.ts
// Shared guard + orchestration for "storno" (cancellation) — used by both
// the internal session route (app/api/invoices/[id]/storno+api.ts) and the
// external v1 route, so the proforma/already-cancelled guards never drift
// between the two.
import { findDeductedAdvanceIds } from "@/lib/invoices/advance-store";
import { createStornoInvoice, getInvoiceById } from "@/lib/invoices/service";
import type { Invoice } from "@/lib/invoices/types";
import { autoSubmitToNavOnFinalize, type NavAutoSubmitResult } from "@/lib/nav/auto-submit";

export type PerformStornoResult =
  | { ok: true; invoice: Invoice; nav: NavAutoSubmitResult | null }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "proforma" }
  | { ok: false; reason: "already_cancelled" }
  | { ok: false; reason: "advance_deducted" };

export async function performStorno(userId: string, id: string): Promise<PerformStornoResult> {
  const existing = await getInvoiceById(userId, id);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.documentType === "proforma") return { ok: false, reason: "proforma" };
  if (existing.status === "cancelled") return { ok: false, reason: "already_cancelled" };

  // An előlegszámla that a live (non-cancelled) végszámla deducts cannot be
  // cancelled: the final invoice and its NAV report reference it. Storno the
  // final invoice first (which frees the advance).
  if (existing.documentType === "advance") {
    const deducted = await findDeductedAdvanceIds(userId, [existing.id]);
    if (deducted.has(existing.id)) return { ok: false, reason: "advance_deducted" };
  }

  const invoice = await createStornoInvoice(userId, existing);
  // A storno is created already final: report it to NAV (operation STORNO,
  // referencing the original) when NAV is configured. Never throws.
  const nav = await autoSubmitToNavOnFinalize(userId, null, invoice);
  return { ok: true, invoice, nav };
}
