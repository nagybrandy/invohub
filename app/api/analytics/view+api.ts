// app/api/analytics/view+api.ts
// Cookieless view counting (plan 2026-12-09 §3.2). The client sends the
// current path; the server keeps only a coarse category (lib/analytics/views.ts).
// Public pages -> page_view with NO user id (even when signed in). App
// screens -> screen_view, only with a session, linked to the user.
// Always 204: a view beacon must never surface an error. Rate-limited per
// client address in memory; the address itself is never stored.
import { track } from "@/lib/analytics/track";
import { classifyView, utmSourceOf } from "@/lib/analytics/views";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/api/rate-limit";
import { auth } from "@/lib/auth";

const PLATFORMS = new Set(["web", "ios", "android"]);
const done = () => new Response(null, { status: 204 });

export async function POST(request: Request) {
  if (!checkRateLimit(`view:${clientIpFromHeaders(request.headers)}`, 60, 60_000).allowed) return done();

  let body: { path?: unknown; platform?: unknown; utmSource?: unknown };
  try {
    body = await request.json();
  } catch {
    return done();
  }
  if (typeof body?.path !== "string" || body.path.length > 300) return done();
  const platform = typeof body.platform === "string" && PLATFORMS.has(body.platform)
    ? (body.platform as "web" | "ios" | "android")
    : undefined;
  const ctx = platform ? { platform } : {};

  const view = classifyView(body.path);
  if (view.kind === "page") {
    const utmSource = utmSourceOf(body.utmSource);
    await track("page_view", ctx, utmSource ? { page: view.page, utmSource } : { page: view.page });
    return done();
  }

  const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
  if (!session?.user) return done();
  await track("screen_view", { userId: session.user.id, ...ctx }, { screen: view.screen });
  return done();
}
