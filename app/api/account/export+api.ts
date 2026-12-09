// app/api/account/export+api.ts
// GET /api/account/export — self-serve data export (GDPR access/portability).
// The signed-in PERSON's own account only (requireActor ignores a selected
// workspace: one person must not download another billing account's data).
// NOTE: workspace-kind accounts (no login) therefore have no export path yet.
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { requireActor, unauthorizedResponse } from "@/lib/api/session";
import { buildAccountExport, exportFilename } from "@/lib/account/data-export";

/** 5 exports per hour per person. */
const EXPORT_RATE_LIMIT = 5;
const EXPORT_RATE_WINDOW_MS = 60 * 60 * 1000;

export async function GET(request: Request) {
  const session = await requireActor(request);
  if (!session) return unauthorizedResponse();
  const userId = session.user.id;

  const { allowed, retryAfterSeconds } = await checkRateLimitShared(
    `account-export:${userId}`,
    EXPORT_RATE_LIMIT,
    EXPORT_RATE_WINDOW_MS
  );
  if (!allowed) {
    return Response.json(
      { error: "Rate limit exceeded. Try again later.", code: "rateLimited" },
      { status: 429, headers: { "Retry-After": String(Math.max(1, retryAfterSeconds)) } }
    );
  }

  const now = new Date();
  const data = await buildAccountExport(userId, now);
  if (!data) return Response.json({ error: "Not found" }, { status: 404 });

  return new Response(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFilename(now)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
