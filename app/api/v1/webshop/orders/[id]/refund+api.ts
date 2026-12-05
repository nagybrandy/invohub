// app/api/v1/webshop/orders/[id]/refund+api.ts
// POST - the shop reports a refund/cancellation (scope webshop:orders).
// Notification only: never storno / helyesbítő / NAV (see lib/webshop/refund.ts).
import { jsonApiResponse, requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { getInvoiceById } from "@/lib/invoices/service";
import { handleRefund, validateRefund } from "@/lib/webshop/refund";
import { orderIdFromRequest } from "@/lib/webshop/order-status";
import { findConnectionByApiKeyId, recordRefund, webshopStore } from "@/lib/webshop/store";

export async function POST(request: Request, { params }: { params?: Promise<{ id?: string }> } = {}) {
  const auth = await requireApiKeyForV1(request, { scope: "webshop:orders" });
  if (!auth.ok) return auth.response;

  const connection = isWebshopKeyScopes(auth.apiKey.scopes ?? null) ? await findConnectionByApiKeyId(auth.apiKey.id) : null;
  if (!connection) {
    return jsonApiResponse({ error: "This API key has no webshop connection.", code: "noWebshopConnection" }, 403);
  }
  if (connection.status === "disabled") {
    return jsonApiResponse({ error: "This webshop connection is disabled.", code: "connectionDisabled" }, 403);
  }

  const text = await request.text();
  if (text.length > 16 * 1024) return jsonApiResponse({ error: "Payload too large.", code: "payloadTooLarge" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonApiResponse({ error: "Invalid JSON body.", code: "invalidJson" }, 400);
  }
  const parsed = validateRefund(body);
  if (!parsed.ok) {
    return jsonApiResponse({ error: "Refund payload is invalid.", code: "validationFailed", errors: parsed.errors }, 400);
  }

  const orderId = await orderIdFromRequest(request, params);
  const result = await handleRefund(connection.id, orderId, parsed.value, {
    findLink: (connectionId, id) => webshopStore.findLink(connectionId, id),
    recordRefund,
    getInvoice: getInvoiceById,
  });
  return jsonApiResponse(result.body, result.status);
}
