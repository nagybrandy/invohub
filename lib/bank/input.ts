// lib/bank/input.ts
// Pure request validators for the /api/bank routes. Amounts travel as decimal strings.
import { toMinor } from "@/lib/bank/money";

export const TRANSACTION_STATUSES = [
  "unmatched",
  "needs_review",
  "auto_confirmed",
  "confirmed",
  "ignored",
] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export type Allocation = { invoiceId: string; amountMinor: number };

export type ConfirmInput = { ok: true; allocations: Allocation[] } | { ok: false; error: string };

const MAX_ALLOCATIONS = 20;

export function parseConfirmInput(body: unknown): ConfirmInput {
  const list = (body as { allocations?: unknown } | null)?.allocations;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: "allocations required" };
  if (list.length > MAX_ALLOCATIONS) return { ok: false, error: "too many allocations" };
  const seen = new Set<string>();
  const allocations: Allocation[] = [];
  for (const raw of list) {
    const a = raw as { invoiceId?: unknown; amount?: unknown };
    if (typeof a?.invoiceId !== "string" || !a.invoiceId.trim()) return { ok: false, error: "invoiceId required" };
    if (typeof a.amount !== "string") return { ok: false, error: "amount must be a decimal string" };
    const amountMinor = toMinor(a.amount);
    if (amountMinor === null || amountMinor <= 0) return { ok: false, error: "amount must be a positive decimal with at most 2 decimals" };
    if (seen.has(a.invoiceId)) return { ok: false, error: "duplicate invoice in allocations" };
    seen.add(a.invoiceId);
    allocations.push({ invoiceId: a.invoiceId, amountMinor });
  }
  return { ok: true, allocations };
}

export const IGNORE_REASONS = ["notInvoice", "private", "other"] as const;
export type IgnoreReason = (typeof IGNORE_REASONS)[number];

/** Body is optional; a reason, when sent, must be one of the UI's list. */
export function parseIgnoreInput(body: unknown): { ok: true; reason?: IgnoreReason } | { ok: false; error: string } {
  const reason = (body as { reason?: unknown } | null)?.reason;
  if (reason === undefined || reason === null) return { ok: true };
  if (typeof reason !== "string" || !(IGNORE_REASONS as readonly string[]).includes(reason)) {
    return { ok: false, error: "invalid reason" };
  }
  return { ok: true, reason: reason as IgnoreReason };
}

export function parseRejectInput(body: unknown): { ok: true; invoiceId: string } | { ok: false; error: string } {
  const id = (body as { invoiceId?: unknown } | null)?.invoiceId;
  if (typeof id !== "string" || !id.trim()) return { ok: false, error: "invoiceId required" };
  return { ok: true, invoiceId: id };
}

export type ListQuery =
  | { ok: true; status?: TransactionStatus; importId?: string; cursor?: string; limit: number }
  | { ok: false; error: string };

export function parseListQuery(url: URL): ListQuery {
  const status = url.searchParams.get("status") ?? undefined;
  if (status !== undefined && !(TRANSACTION_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: "invalid status" };
  }
  const rawLimit = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(50, Math.floor(rawLimit)) : 50;
  return {
    ok: true,
    status: status as TransactionStatus | undefined,
    importId: url.searchParams.get("importId") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit,
  };
}
