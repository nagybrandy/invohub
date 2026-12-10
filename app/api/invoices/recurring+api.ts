// app/api/invoices/recurring+api.ts
// List / create recurring-invoice templates (docs/plans/2026-12-06-recurring-invoices.md §5).
// Billing-account scoping: requireSession swaps session.user.id to the selected
// account and every query in lib/recurring/service.ts filters by it.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { todayBudapestIso } from "@/lib/dates/iso-day";
import { createTemplate, listTemplates } from "@/lib/recurring/service";
import { parseCreateInput } from "@/lib/recurring/validate";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    if (!session) return unauthorizedResponse();
    return jsonResponse({ templates: await listTemplates(session.user.id) });
  } catch (error) {
    console.error("[GET /api/invoices/recurring]", error);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession(request);
    if (!session) return unauthorizedResponse();

    const body = await request.json().catch(() => null);
    const parsed = parseCreateInput(body, todayBudapestIso());
    if (!parsed.ok) return jsonResponse({ error: parsed.code, code: parsed.code }, 422);

    const result = await createTemplate(session.user.id, parsed.value);
    if (!result.ok) return jsonResponse({ error: result.code, code: result.code }, result.status);
    return jsonResponse({ template: result.value }, 201);
  } catch (error) {
    console.error("[POST /api/invoices/recurring]", error);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
}
