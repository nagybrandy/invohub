// app/api/invoices/open-advances+api.ts
// GET ?clientId=&clientName=&currency=&invoiceId= — the partner's open
// (issued, not yet deducted) előlegszámlák, each with its ready-made linked
// deduction lines, for the composer's "Előleg levonása" offer. `invoiceId` is
// the final-invoice draft being edited (its own deductions don't hide an
// advance). Always scoped to the session user.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { listOpenAdvanceOffers } from "@/lib/invoices/final-invoice-handler";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const url = new URL(request.url);
  const clientName = url.searchParams.get("clientName")?.trim() ?? "";
  const clientId = url.searchParams.get("clientId")?.trim() || undefined;
  const clientTaxNumber = url.searchParams.get("clientTaxNumber")?.trim() || undefined;
  const currency = url.searchParams.get("currency")?.trim() || "HUF";
  const invoiceId = url.searchParams.get("invoiceId")?.trim() || undefined;

  // No partner yet -> nothing to offer (and no query).
  if (!clientName && !clientId) return jsonResponse({ advances: [] });

  const advances = await listOpenAdvanceOffers(
    session.user.id,
    { clientId, clientName, clientTaxNumber, currency },
    invoiceId
  );
  return jsonResponse({ advances });
}
