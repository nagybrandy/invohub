// app/api/nav/readback+api.ts
// Reads back what NAV stored for an invoice whose submission is DONE
// (queryInvoiceData) and stores the match/mismatch verdict — backs the
// "NAV visszaolvasás" action on the invoice detail NAV card. Read-only
// towards NAV; never changes the submission status.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { getInvoiceById } from "@/lib/invoices/service";
import { runNavReadback } from "@/lib/nav/readback-run";

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const body = (await request.json().catch(() => ({}))) as { invoiceId?: string };
  if (!body.invoiceId) return jsonResponse({ error: "invoiceId required." }, 400);

  const invoice = await getInvoiceById(session.user.id, body.invoiceId);
  if (!invoice) return jsonResponse({ error: "Invoice not found." }, 404);

  const outcome = await runNavReadback(session.user.id, invoice);
  switch (outcome.kind) {
    case "checked":
      return jsonResponse({ status: outcome.status, diffs: outcome.diffs });
    case "notDone":
      return jsonResponse({ error: "NAV has not finished processing this invoice.", code: "readbackNotDone" }, 409);
    case "unsupported":
      return jsonResponse({ error: "Read-back is not available in demo mode.", code: "readbackUnsupported" }, 422);
    case "failed":
      return jsonResponse({ error: outcome.error, code: "readbackFailed" }, 502);
  }
}
