// app/api/invoices/preview/layout+api.ts
// The composer's "real invoice" view: renders an UNSAVED composer payload with
// the SAME renderers as the issued PDF (buildInvoicePdfContext +
// generateInvoiceDisplayList, i.e. generateInvoicePdf with a read-only tap)
// and returns what was drawn as a display list (lib/invoices/paper/
// display-list.ts) plus the region rectangles, so the client can replay the
// exact page and make it editable. Same parsing, same company / template /
// buyer lookup under the session user, and the same unnumbered-draft
// treatment as POST /api/invoices/preview/pdf. Nothing is persisted.
//
// `knownLogoHash`: the logo image is large and rarely changes; when the
// client already holds the logo with this hash, it is left out of the reply.
import { requireSession, unauthorizedResponse } from "@/lib/api/session";
import { buildInvoicePdfContext } from "@/lib/invoices/build-pdf-context";
import { parseDraftPreviewInvoice } from "@/lib/invoices/draft-preview";
import { generateInvoiceDisplayList } from "@/lib/invoices/generate-pdf";

const MAX_BODY_BYTES = 1_000_000;
const MAX_LOGO_HASH_LENGTH = 128;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  // A composer draft is a few KB; refuse anything far bigger before parsing it.
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json({ error: "Request body too large." }, 413);

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: "Request body too large." }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const parsed = parseDraftPreviewInvoice(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const rawHash = (body as { knownLogoHash?: unknown }).knownLogoHash;
  if (typeof rawHash === "string" && rawHash.length > MAX_LOGO_HASH_LENGTH) {
    return json({ error: "knownLogoHash is too long." }, 400);
  }
  const knownLogoHash = typeof rawHash === "string" ? rawHash : undefined;

  try {
    const ctx = await buildInvoicePdfContext(session.user.id, parsed.invoice);
    const { list, unsupported } = await generateInvoiceDisplayList(ctx);
    if (unsupported.length > 0) {
      console.warn("preview/layout: renderer drew primitives the display list cannot express", unsupported);
    }
    const logo = list.logo && list.logo.hash === knownLogoHash ? undefined : list.logo;
    return json({ ...list, logo }, 200);
  } catch (error) {
    console.error("preview/layout: draft layout render failed", error);
    return json({ error: "Preview could not be generated." }, 500);
  }
}
