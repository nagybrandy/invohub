// app/api/invoices/recurring/[id]/missed+api.ts
// The user decides about missed periods: create a draft for the chosen ones or
// dismiss them (docs/plans/2026-12-06-recurring-invoices.md §3.2, §5). A
// template of another billing account answers 404 (never 403).
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveMissedPeriods } from "@/lib/recurring/missed";
import { recurringMissedStore } from "@/lib/recurring/store";
import { parseMissedInput } from "@/lib/recurring/validate";

type Ctx = { params?: Promise<{ id: string }> | { id: string } };

export async function POST(request: Request, { params }: Ctx) {
  try {
    const session = await requireSession(request);
    if (!session) return unauthorizedResponse();
    const id = await resolveIdParam(request, params);
    if (!id) return jsonResponse({ error: "Not found", code: "notFound" }, 404);

    const body = await request.json().catch(() => null);
    const parsed = parseMissedInput(body);
    if (!parsed.ok) return jsonResponse({ error: parsed.code, code: parsed.code }, 422);

    const result = await resolveMissedPeriods(session.user.id, id, parsed.value, new Date(), {
      store: recurringMissedStore,
    });
    if (!result.ok) {
      if (result.status === 404) return jsonResponse({ error: "Not found", code: "notFound" }, 404);
      return jsonResponse(
        { error: result.code, code: result.code, ...(result.code === "missed_exceeds_remaining" ? { allowed: result.allowed } : {}) },
        422
      );
    }
    return jsonResponse(result.value);
  } catch (error) {
    console.error("[POST /api/invoices/recurring/:id/missed]", error);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
}
