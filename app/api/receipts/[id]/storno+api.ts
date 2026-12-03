// app/api/receipts/[id]/storno+api.ts
// Cancel an issued receipt (nyugta sztornó): creates a new, strictly numbered
// cancelling receipt with negated lines and flags the original cancelled.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { stornoReceipt } from "@/lib/receipts/service";

type Params = { id: string };

export async function POST(
  request: Request,
  { params }: { params?: Promise<Params> | Params }
) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const id = await resolveIdParam(request, params);
  if (!id?.trim()) {
    return jsonResponse({ error: "Receipt id is required." }, 400);
  }

  try {
    const result = await stornoReceipt(session.user.id, id);
    if (!result.ok) {
      if (result.reason === "not_found") return jsonResponse({ error: "Not found" }, 404);
      if (result.reason === "is_storno") {
        return jsonResponse(
          { code: "receiptIsStorno", error: "A cancelling receipt cannot be cancelled." },
          409
        );
      }
      return jsonResponse(
        { code: "receiptAlreadyCancelled", error: "Receipt is already cancelled." },
        409
      );
    }
    return jsonResponse({ receipt: result.receipt, original: result.original }, 201);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to cancel receipt.";
    return jsonResponse({ error: message }, 500);
  }
}
