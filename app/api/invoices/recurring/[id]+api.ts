// app/api/invoices/recurring/[id]+api.ts
// One recurring-invoice template: read, edit / pause / resume, delete. A
// template of another billing account answers 404 (never 403), as everywhere.
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { deleteTemplate, getTemplate, updateTemplate } from "@/lib/recurring/service";
import { parseUpdateInput } from "@/lib/recurring/validate";

type Params = { id: string };
type Ctx = { params?: Promise<Params> | Params };

export async function GET(request: Request, { params }: Ctx) {
  try {
    const session = await requireSession(request);
    if (!session) return unauthorizedResponse();
    const id = await resolveIdParam(request, params);
    const template = id ? await getTemplate(session.user.id, id) : null;
    if (!template) return jsonResponse({ error: "Not found" }, 404);
    return jsonResponse({ template });
  } catch (error) {
    console.error("[GET /api/invoices/recurring/:id]", error);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
}

export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const session = await requireSession(request);
    if (!session) return unauthorizedResponse();
    const id = await resolveIdParam(request, params);
    if (!id) return jsonResponse({ error: "Not found" }, 404);

    const body = await request.json().catch(() => null);
    const parsed = parseUpdateInput(body);
    if (!parsed.ok) return jsonResponse({ error: parsed.code, code: parsed.code }, 422);

    const result = await updateTemplate(session.user.id, id, parsed.value);
    if (!result.ok) {
      return jsonResponse(
        { error: result.status === 404 ? "Not found" : result.code, code: result.code },
        result.status
      );
    }
    return jsonResponse({ template: result.value });
  } catch (error) {
    console.error("[PATCH /api/invoices/recurring/:id]", error);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const session = await requireSession(request);
    if (!session) return unauthorizedResponse();
    const id = await resolveIdParam(request, params);
    const deleted = id ? await deleteTemplate(session.user.id, id) : false;
    if (!deleted) return jsonResponse({ error: "Not found" }, 404);
    return jsonResponse({ ok: true });
  } catch (error) {
    console.error("[DELETE /api/invoices/recurring/:id]", error);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
}
