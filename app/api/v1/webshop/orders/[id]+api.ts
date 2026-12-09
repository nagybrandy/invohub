// app/api/v1/webshop/orders/[id]+api.ts
// GET - status of one order of the key's own connection (scope webshop:orders).
// The plugin polls this for orders it knows are drafts.
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { jsonNoStore } from "@/lib/webshop/no-store";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { getInvoiceById } from "@/lib/invoices/service";
import { buildOrderStatus, orderIdFromRequest } from "@/lib/webshop/order-status";
import { findConnectionByApiKeyId, webshopStore } from "@/lib/webshop/store";

export async function GET(request: Request, { params }: { params?: Promise<{ id?: string }> } = {}) {
  const auth = await requireApiKeyForV1(request, { scope: "webshop:orders" });
  if (!auth.ok) return auth.response;

  const connection = isWebshopKeyScopes(auth.apiKey.scopes ?? null) ? await findConnectionByApiKeyId(auth.apiKey.id) : null;
  if (!connection) {
    return jsonNoStore({ error: "This API key has no webshop connection.", code: "noWebshopConnection" }, 403);
  }
  if (connection.status === "disabled") {
    return jsonNoStore({ error: "This webshop connection is disabled.", code: "connectionDisabled" }, 403);
  }

  const orderId = await orderIdFromRequest(request, params);
  const link = orderId ? await webshopStore.findLink(connection.id, orderId) : null;
  if (!link) return jsonNoStore({ error: "Order not found.", code: "orderNotFound" }, 404);

  const invoice = link.invoiceId ? await getInvoiceById(link.userId, link.invoiceId) : null;
  return jsonNoStore(buildOrderStatus(link, invoice));
}
