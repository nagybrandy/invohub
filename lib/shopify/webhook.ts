// lib/shopify/webhook.ts
// Routes one verified Shopify webhook (HMAC already checked by the route) to
// the shared webshop flow. All I/O is injected so it is unit-testable.
//
// Status codes matter: Shopify retries any non-2xx (up to 8 times over 4 h).
// So business outcomes (draft, duplicate, unknown shop, payload InvoHub cannot
// read) answer 200, and only transient failures answer 5xx / 409.
import { shopifyOrderToWebshopOrder } from "@/lib/shopify/order-to-webshop";
import type { ShopifyOrder } from "@/lib/shopify/order-types";
import { validateWebshopOrder } from "@/lib/webshop/order-schema";
import type { ProcessResult } from "@/lib/webshop/process-order";
import type { RefundNotice } from "@/lib/webshop/refund";
import type { ConnectionRecord } from "@/lib/webshop/store-types";
import type { WebshopOrderV1 } from "@/lib/webshop/types";

export type ShopifyWebhookDeps = {
  /** The live (not disconnected) connection for this shop, or null. */
  findConnection: (shop: string) => Promise<ConnectionRecord | null>;
  processOrder: (connection: ConnectionRecord, order: WebshopOrderV1) => Promise<ProcessResult>;
  handleRefund: (connection: ConnectionRecord, orderId: string, notice: RefundNotice) => Promise<{ status: number }>;
  /** app/uninstalled: disconnect (invoices, drafts and order links stay). */
  disconnectShop: (shop: string) => Promise<void>;
  /** Drops buyer PII snapshots of these Shopify orders (all of the shop's connections). */
  redactOrders: (shop: string, orderIds: string[]) => Promise<void>;
  /** Drops every buyer PII snapshot of the shop. */
  redactShop: (shop: string) => Promise<void>;
  log: (message: string) => void;
};

export type WebhookInput = { topic: string; shop: string; body: unknown };
export type WebhookOutcome = { status: number; body: Record<string, unknown> };

const ok = (body: Record<string, unknown> = {}): WebhookOutcome => ({ status: 200, body: { ok: true, ...body } });

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const idString = (v: unknown) => (typeof v === "number" || typeof v === "string" ? String(v) : null);

/** Shopify refund (refunds/create) -> the shared refund notice; null when it carries no money back. */
export function shopifyRefundToNotice(body: unknown): { orderId: string; notice: RefundNotice } | null {
  if (!isRec(body)) return null;
  const orderId = idString(body.order_id);
  const refundId = idString(body.id);
  if (!orderId || !refundId) return null;
  const txs = (Array.isArray(body.transactions) ? body.transactions : []).filter(
    (t): t is Rec => isRec(t) && t.kind === "refund" && (t.status === "success" || t.status === undefined)
  );
  const amount = txs.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const currency = txs.map((t) => t.currency).find((c): c is string => typeof c === "string") ?? "HUF";
  const occurredAt = typeof body.processed_at === "string" ? body.processed_at : typeof body.created_at === "string" ? body.created_at : null;
  if (!occurredAt) return null;
  return {
    orderId,
    notice: {
      mode: txs.length > 0 && txs.every((t) => t.test === true) ? "test" : "live",
      type: "refund",
      refundId,
      // Shopify does not say "full"; the review screen shows the amount instead.
      full: false,
      amount: Math.round(amount * 100) / 100,
      currency: currency.toUpperCase(),
      reason: typeof body.note === "string" ? body.note.slice(0, 500) : "",
      occurredAt,
    },
  };
}

export async function handleShopifyWebhook(input: WebhookInput, deps: ShopifyWebhookDeps): Promise<WebhookOutcome> {
  const { topic, shop, body } = input;

  switch (topic) {
    case "customers/data_request":
      // InvoHub keeps the order snapshot and the invoice; the merchant gets the
      // data from InvoHub support. TODO(owner/privacy): in-app notice to the shop owner.
      deps.log(`[shopify] customers/data_request for ${shop}`);
      return ok();
    case "customers/redact": {
      const ids = isRec(body) && Array.isArray(body.orders_to_redact) ? body.orders_to_redact.map(idString).filter((x): x is string => !!x) : [];
      if (ids.length) await deps.redactOrders(shop, ids);
      // Issued invoices stay: accounting retention rules require keeping them.
      return ok({ redacted: ids.length });
    }
    case "shop/redact":
      await deps.redactShop(shop);
      return ok();
    case "app/uninstalled":
      await deps.disconnectShop(shop);
      return ok();
  }

  const connection = await deps.findConnection(shop);
  if (!connection) return ok({ ignored: "noConnection" });

  if (topic === "orders/paid") {
    const parsed = validateWebshopOrder(shopifyOrderToWebshopOrder(body as ShopifyOrder, { shopDomain: shop }));
    if (!parsed.ok) {
      // A retry would fail the same way; log paths only (no buyer data).
      deps.log(`[shopify] unreadable order from ${shop}: ${parsed.errors.map((e) => e.path).join(",")}`);
      return ok({ ignored: "invalidOrder" });
    }
    const result = await deps.processOrder(connection, parsed.order);
    if (result.status >= 500 || result.status === 409) return { status: result.status, body: { ok: false } };
    return ok({ outcome: (result.body as Rec | null)?.outcome ?? null });
  }

  if (topic === "refunds/create") {
    const mapped = shopifyRefundToNotice(body);
    if (!mapped) return ok({ ignored: "invalidRefund" });
    const res = await deps.handleRefund(connection, mapped.orderId, mapped.notice);
    if (res.status >= 500) return { status: res.status, body: { ok: false } };
    return ok();
  }

  return ok({ ignored: "unknownTopic" });
}
