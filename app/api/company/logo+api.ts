// app/api/company/logo+api.ts
// GET / POST / DELETE the signed-in account's invoice logo.
// POST body: { base64: string } (raw base64 or a data: URI). The type is
// decided by magic bytes, never by what the client claims.
import { logSafeError, safeErrorMessage } from "@/lib/api/safe-error";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { clearCompanyLogo, getCompanyLogo, setCompanyLogo } from "@/lib/companies/logo-service";
import { LOGO_MAX_BYTES, validateLogoUpload, type LogoErrorCode } from "@/lib/companies/logo-validation";

// base64 inflates by 4/3; leave headroom for the JSON envelope.
const MAX_BODY_BYTES = Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 1024;

const STATUS: Record<LogoErrorCode, number> = {
  empty: 400,
  tooLarge: 413,
  unsupportedType: 415,
  unsafeSvg: 415,
};

const MESSAGE: Record<LogoErrorCode, string> = {
  empty: "The file is empty.",
  tooLarge: "The logo must be at most 500 KB.",
  unsupportedType: "Only PNG, JPEG or SVG logos are supported.",
  unsafeSvg: "This SVG contains content that is not allowed.",
};

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  try {
    return jsonResponse({ logo: await getCompanyLogo(session.user.id) });
  } catch (error) {
    logSafeError("[GET /api/company/logo]", error);
    return jsonResponse({ error: safeErrorMessage(error, "Failed to load logo.") }, 500);
  }
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return jsonResponse({ error: MESSAGE.tooLarge, code: "tooLarge" }, 413);
  }

  let base64: unknown;
  try {
    base64 = ((await request.json()) as { base64?: unknown } | null)?.base64;
  } catch {
    base64 = undefined;
  }
  if (typeof base64 !== "string" || base64.trim() === "") {
    return jsonResponse({ error: "A base64 file is required.", code: "invalidBody" }, 400);
  }
  if (base64.length > MAX_BODY_BYTES) {
    return jsonResponse({ error: MESSAGE.tooLarge, code: "tooLarge" }, 413);
  }

  const payload = base64.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "");
  const result = validateLogoUpload(Buffer.from(payload, "base64"));
  if (!result.ok) {
    return jsonResponse({ error: MESSAGE[result.code], code: result.code }, STATUS[result.code]);
  }

  try {
    const stored = await setCompanyLogo(session.user.id, result.dataUri);
    if (!stored) {
      return jsonResponse({ error: "Save your company details first.", code: "companyRequired" }, 409);
    }
    return jsonResponse({ logo: { dataUri: result.dataUri, mime: result.mime, size: result.size } });
  } catch (error) {
    logSafeError("[POST /api/company/logo]", error);
    return jsonResponse({ error: safeErrorMessage(error, "Failed to save logo.") }, 500);
  }
}

export async function DELETE(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  try {
    await clearCompanyLogo(session.user.id);
    return jsonResponse({ logo: null });
  } catch (error) {
    logSafeError("[DELETE /api/company/logo]", error);
    return jsonResponse({ error: safeErrorMessage(error, "Failed to remove logo.") }, 500);
  }
}
