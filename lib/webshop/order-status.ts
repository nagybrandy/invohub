// lib/webshop/order-status.ts
// Shared helpers for the per-order webshop endpoints
// (GET /orders/:id, GET /orders/:id/pdf, POST /orders/:id/refund).
import type { Invoice } from "@/lib/invoices/types";
import type { LinkRecord } from "@/lib/webshop/store-types";

/** :id from the router params, falling back to the request path (serverless). */
export async function orderIdFromRequest(request: Request, params?: Promise<{ id?: string }> | { id?: string }): Promise<string> {
  const resolved = params == null ? undefined : params instanceof Promise ? await params : params;
  const fromRouter = resolved?.id?.trim();
  if (fromRouter) return fromRouter;
  const match = new URL(request.url).pathname.match(/\/webshop\/orders\/([^/]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

/** Status body for GET /orders/:id (the plugin's DraftPoller reads `outcome`). */
export function buildOrderStatus(link: LinkRecord, invoice: Pick<Invoice, "id" | "invoiceNumber" | "status" | "currency"> | null) {
  const outcome = link.state === "finalized" ? "finalized" : link.state === "discarded" ? "discarded" : "draft";
  const issued = outcome === "finalized" && !!invoice?.invoiceNumber;
  return {
    outcome,
    duplicate: false,
    wouldBe: null,
    order: { id: link.externalOrderId, number: link.externalOrderNumber ?? null },
    invoice:
      outcome === "discarded" || !link.invoiceId
        ? null
        : {
            id: link.invoiceId,
            number: invoice?.invoiceNumber || null,
            status: invoice?.status ?? null,
            currency: invoice?.currency ?? link.currency ?? null,
            grossTotal: link.orderTotal ? Number(link.orderTotal) : null,
            pdfPath: issued ? `/api/v1/webshop/orders/${encodeURIComponent(link.externalOrderId)}/pdf` : null,
          },
    reasons: link.reasons,
  };
}
