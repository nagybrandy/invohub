// lib/webshop/refund.ts
// Refund / cancellation NOTIFICATION from the shop (spec §8). It never creates a
// storno or helyesbítő and never touches a finalized invoice: it only records
// the notice on the order link and, for a draft, flags it for review with the
// non-blocking `orderRefunded` reason.
import type { Invoice } from "@/lib/invoices/types";
import type { LinkRecord } from "@/lib/webshop/store-types";
import type { ReviewReason } from "@/lib/webshop/types";

export type RefundNotice = {
  mode: "live" | "test";
  type: "refund" | "cancelled";
  refundId: string;
  full: boolean;
  amount: number;
  currency: string;
  reason: string;
  occurredAt: string;
};

export type RefundDeps = {
  findLink: (connectionId: string, orderId: string) => Promise<LinkRecord | null>;
  recordRefund: (
    linkId: string,
    patch: { refundState: "reported"; refundPayload: RefundNotice; reasons?: ReviewReason[] }
  ) => Promise<void>;
  getInvoice: (userId: string, id: string) => Promise<Pick<Invoice, "id" | "invoiceNumber"> | null>;
};

const OFFSET_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

export function validateRefund(body: unknown): { ok: true; value: RefundNotice } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const b = (typeof body === "object" && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  if (b.schemaVersion !== 1) errors.push("schemaVersion");
  if (b.mode !== "live" && b.mode !== "test") errors.push("mode");
  if (b.type !== "refund" && b.type !== "cancelled") errors.push("type");
  if (typeof b.refundId !== "string" || !/^[A-Za-z0-9_.:-]{1,64}$/.test(b.refundId)) errors.push("refundId");
  if (typeof b.amount !== "number" || !Number.isFinite(b.amount) || b.amount < 0 || b.amount > 1e9) errors.push("amount");
  if (typeof b.currency !== "string" || !/^[A-Za-z]{3}$/.test(b.currency)) errors.push("currency");
  if (typeof b.occurredAt !== "string" || !OFFSET_DATETIME.test(b.occurredAt) || Number.isNaN(Date.parse(b.occurredAt))) {
    errors.push("occurredAt");
  }
  if (b.reason !== undefined && b.reason !== null && (typeof b.reason !== "string" || b.reason.length > 500)) errors.push("reason");
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      mode: b.mode as "live" | "test",
      type: b.type as "refund" | "cancelled",
      refundId: b.refundId as string,
      full: b.full === true,
      amount: b.amount as number,
      currency: (b.currency as string).toUpperCase(),
      reason: typeof b.reason === "string" ? b.reason.trim() : "",
      occurredAt: b.occurredAt as string,
    },
  };
}

export async function handleRefund(
  connectionId: string,
  orderId: string,
  notice: RefundNotice,
  deps: RefundDeps
): Promise<{ status: number; body: unknown }> {
  const link = await deps.findLink(connectionId, orderId);
  if (!link) return { status: 404, body: { error: "Order not found.", code: "orderNotFound" } };

  // Test mode: acknowledge, store nothing.
  if (notice.mode === "test") return { status: 200, body: { acknowledged: true, dryRun: true } };

  const hasInvoice = (link.state === "finalized" || link.state === "draft") && !!link.invoiceId;
  const invoice = hasInvoice ? await deps.getInvoice(link.userId, link.invoiceId as string) : null;
  const action =
    link.state === "finalized" && link.invoiceId ? "manualStornoRequired" : link.state === "draft" && link.invoiceId ? "draftFlagged" : "noInvoice";
  const summary = invoice ? { id: invoice.id, number: invoice.invoiceNumber || null } : link.invoiceId && hasInvoice ? { id: link.invoiceId, number: null } : null;

  const already = (link.refundPayload as { refundId?: string } | null | undefined)?.refundId === notice.refundId;
  if (!already) {
    let reasons: ReviewReason[] | undefined;
    if (action === "draftFlagged" && !link.reasons.some((r) => r.code === "orderRefunded")) {
      reasons = [...link.reasons, { code: "orderRefunded", blocking: false }];
    }
    await deps.recordRefund(link.id, { refundState: "reported", refundPayload: notice, reasons });
  }
  return { status: 202, body: { acknowledged: true, action, invoice: summary } };
}
