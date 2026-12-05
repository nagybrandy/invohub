// app/api/v1/webshop/orders/[id]/pdf+api.ts
// GET - the invoice PDF of an order of the key's OWN connection (scope
// webshop:orders). This is the only read a webshop key has: it cannot enumerate
// invoices. A draft answers 409 invoiceNotIssued.
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { jsonNoStore } from "@/lib/webshop/no-store";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { buildInvoicePdfContext } from "@/lib/invoices/build-pdf-context";
import { generateInvoicePdf, invoicePdfFilename } from "@/lib/invoices/generate-pdf";
import { getInvoiceById } from "@/lib/invoices/service";
import { orderIdFromRequest } from "@/lib/webshop/order-status";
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

  const invoice = link.state === "finalized" && link.invoiceId ? await getInvoiceById(link.userId, link.invoiceId) : null;
  if (!invoice || invoice.status === "draft" || !invoice.invoiceNumber) {
    return jsonNoStore({ error: "The invoice has not been issued yet.", code: "invoiceNotIssued" }, 409);
  }

  const pdf = await generateInvoicePdf(await buildInvoicePdfContext(link.userId, invoice));
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoicePdfFilename(invoice.invoiceNumber)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
