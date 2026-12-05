// app/api/v1/webshop/orders/[id]/refund+api.ts
// POST - the shop reports a refund/cancellation (scope webshop:orders).
// Notification only: never storno / helyesbítő / NAV (see lib/webshop/refund.ts).
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { jsonNoStore } from "@/lib/webshop/no-store";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { getInvoiceById } from "@/lib/invoices/service";
import { handleRefund, validateRefund } from "@/lib/webshop/refund";
import { orderIdFromRequest } from "@/lib/webshop/order-status";
import { encodeNotificationText } from "@/lib/notifications/i18n";
import { createNotificationOnce } from "@/lib/notifications/service";
import { findConnectionByApiKeyId, recordRefund, savePendingRefund, webshopStore } from "@/lib/webshop/store";

export async function POST(request: Request, { params }: { params?: Promise<{ id?: string }> } = {}) {
  const auth = await requireApiKeyForV1(request, { scope: "webshop:orders" });
  if (!auth.ok) return auth.response;

  const connection = isWebshopKeyScopes(auth.apiKey.scopes ?? null) ? await findConnectionByApiKeyId(auth.apiKey.id) : null;
  if (!connection) {
    return jsonNoStore({ error: "This API key has no webshop connection.", code: "noWebshopConnection" }, 403);
  }
  if (connection.status === "disabled") {
    return jsonNoStore({ error: "This webshop connection is disabled.", code: "connectionDisabled" }, 403);
  }

  const text = await request.text();
  if (text.length > 16 * 1024) return jsonNoStore({ error: "Payload too large.", code: "payloadTooLarge" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonNoStore({ error: "Invalid JSON body.", code: "invalidJson" }, 400);
  }
  const parsed = validateRefund(body);
  if (!parsed.ok) {
    return jsonNoStore({ error: "Refund payload is invalid.", code: "validationFailed", errors: parsed.errors }, 400);
  }

  const orderId = await orderIdFromRequest(request, params);
  const result = await handleRefund(connection.id, orderId, parsed.value, {
    findLink: (connectionId, id) => webshopStore.findLink(connectionId, id),
    recordRefund,
    getInvoice: getInvoiceById,
    savePending: (connectionId, id, notice) => savePendingRefund(connectionId, id, notice),
    // One notification per (link, refundId); never an automatic storno.
    notifyStorno: async (info) => {
      await createNotificationOnce(info.userId, {
        type: "system",
        title: encodeNotificationText("notifications.content.webshopRefundTitle", { order: info.orderNumber }),
        body: encodeNotificationText("notifications.content.webshopRefundBody", { number: info.invoiceNumber }),
        href: `/invoices/${info.invoiceId}`,
        referenceKey: `webshop-refund:${info.linkId}:${info.refundId}`,
      });
    },
  });
  return jsonNoStore(result.body, result.status);
}
