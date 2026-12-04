// app/api/invoices/[id]/final-invoice+api.ts
// "Végszámla készítése" — creates a DRAFT final invoice that deducts this
// issued előlegszámla (and, optionally, further advances of the same partner
// and currency from the body: { extraAdvanceIds: string[] }). Nothing is
// numbered and no advance is altered; orchestration and the
// double-deduction block live in lib/invoices/final-invoice-handler.ts.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { performCreateFinalInvoice } from "@/lib/invoices/final-invoice-handler";

type Params = { id: string };

export async function POST(request: Request, { params }: { params: Promise<Params> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const id = await resolveIdParam(request, params);

  let extraAdvanceIds: string[] = [];
  try {
    const body = (await request.json()) as { extraAdvanceIds?: unknown };
    if (Array.isArray(body?.extraAdvanceIds)) {
      extraAdvanceIds = body.extraAdvanceIds.filter((value): value is string => typeof value === "string");
    }
  } catch {
    // No/invalid body: just the advance in the path.
  }

  const result = await performCreateFinalInvoice(session.user.id, id, extraAdvanceIds);

  if (!result.ok) {
    if (result.reason === "not_found") return jsonResponse({ error: "Not found" }, 404);
    if (result.reason === "already_deducted") {
      return jsonResponse(
        { code: "advanceAlreadyDeducted", advanceInvoiceIds: result.advanceInvoiceIds },
        409
      );
    }
    return jsonResponse({ code: result.reason }, 400);
  }

  return jsonResponse({ invoice: result.invoice }, 201);
}
