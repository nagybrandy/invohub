// app/api/shopify/webhooks+api.ts
// POST - every Shopify webhook (orders/paid, refunds/create, app/uninstalled and
// the mandatory compliance topics). The raw body's HMAC is checked with the app
// secret before anything is parsed; a bad signature is a 401 (Shopify's rule).
import { getInvoiceById } from "@/lib/invoices/service";
import { encodeNotificationText } from "@/lib/notifications/i18n";
import { createNotificationOnce } from "@/lib/notifications/service";
import { shopifyConfig } from "@/lib/shopify/config";
import {
  disconnectShopifyShop,
  findLiveShopifyConnection,
  redactShopifyOrders,
  redactShopifyShop,
} from "@/lib/shopify/connections";
import { isValidShopDomain, verifyWebhookHmac } from "@/lib/shopify/verify";
import { handleShopifyWebhook } from "@/lib/shopify/webhook";
import { defaultProcessDeps } from "@/lib/webshop/default-deps";
import { MAX_WEBSHOP_BODY_BYTES } from "@/lib/webshop/order-schema";
import { processWebshopOrder } from "@/lib/webshop/process-order";
import { handleRefund } from "@/lib/webshop/refund";
import { recordRefund, savePendingRefund, webshopStore } from "@/lib/webshop/store";

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const cfg = shopifyConfig();
  if (!cfg) return json({ error: "Shopify is not configured." }, 503);

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_WEBSHOP_BODY_BYTES * 4) return json({ error: "Payload too large." }, 413);
  const raw = await request.text();
  if (!verifyWebhookHmac(raw, request.headers.get("x-shopify-hmac-sha256"), cfg.clientSecret)) {
    return json({ error: "Invalid signature." }, 401);
  }
  const topic = request.headers.get("x-shopify-topic") ?? "";
  const shop = (request.headers.get("x-shopify-shop-domain") ?? "").toLowerCase();
  if (!isValidShopDomain(shop)) return json({ error: "Invalid shop." }, 400);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  try {
    const result = await handleShopifyWebhook(
      { topic, shop, body },
      {
        findConnection: findLiveShopifyConnection,
        processOrder: (connection, order) => processWebshopOrder(connection, order, defaultProcessDeps()),
        handleRefund: (connection, orderId, notice) =>
          handleRefund(connection.id, orderId, notice, {
            findLink: (connectionId, id) => webshopStore.findLink(connectionId, id),
            recordRefund,
            getInvoice: getInvoiceById,
            savePending: (connectionId, id, n) => savePendingRefund(connectionId, id, n),
            notifyStorno: async (info) => {
              await createNotificationOnce(info.userId, {
                type: "system",
                title: encodeNotificationText("notifications.content.webshopRefundTitle", { order: info.orderNumber }),
                body: encodeNotificationText("notifications.content.webshopRefundBody", { number: info.invoiceNumber }),
                href: `/invoices/${info.invoiceId}`,
                referenceKey: `webshop-refund:${info.linkId}:${info.refundId}`,
              });
            },
          }),
        disconnectShop: (s) => disconnectShopifyShop(s),
        redactOrders: redactShopifyOrders,
        redactShop: redactShopifyShop,
        log: (m) => console.error(m),
      }
    );
    return json(result.body, result.status);
  } catch (error) {
    // 5xx -> Shopify retries later. Never log the body (buyer data).
    console.error("[shopify webhook]", topic, error instanceof Error ? error.message : "unknown error");
    return json({ ok: false }, 500);
  }
}
