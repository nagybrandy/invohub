// app/api/invoices/[id]/e-invoice+api.ts
// GET /api/invoices/:id/e-invoice — the invoice as a structured e-invoice
// (OASIS UBL 2.1, EN 16931; see lib/invoices/e-invoice/ubl.ts), downloaded
// next to the PDF. 422 lists what is missing when the invoice can't be one
// (draft, díjbekérő, incomplete seller/buyer data, missing exchange rate).
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { generateEInvoice } from "@/lib/invoices/e-invoice/generate";

type Params = { id: string };

export async function GET(request: Request, { params }: { params: Promise<Params> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const id = await resolveIdParam(request, params);
  try {
    const result = await generateEInvoice(session.user.id, id);
    if (!result.ok) {
      if (result.reason === "notFound") return jsonResponse({ error: "Not found" }, 404);
      return jsonResponse(
        { error: "eInvoiceIncomplete", code: "eInvoiceIncomplete", problems: result.problems },
        422
      );
    }
    return new Response(result.xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[GET /api/invoices/[id]/e-invoice]", error);
    return jsonResponse({ error: "eInvoiceFailed", code: "eInvoiceFailed" }, 500);
  }
}
