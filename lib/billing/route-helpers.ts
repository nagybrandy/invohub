// lib/billing/route-helpers.ts
// Shared by the billing routes: who may change billing, and where Stripe
// sends the person back to.
import { canManageAccess } from "@/lib/workspaces/permissions";
import { sessionRole } from "@/lib/api/session";

/** Only owner/admin of the billing account may start checkout or open the portal. */
export const canChangeBilling = (session: unknown): boolean => canManageAccess(sessionRole(session));

export function forbiddenResponse(): Response {
  return Response.json({ error: "Only an owner or administrator can change billing.", code: "forbidden" }, { status: 403 });
}

/**
 * Absolute base URL of the app for Stripe return URLs. In production it comes
 * ONLY from configuration (never the request, which a proxy or Host header can
 * influence); without it callers must fail closed (null -> 503). The request
 * origin is a development convenience only.
 */
export function appBaseUrl(request: Request): string | null {
  const configured = process.env.BETTER_AUTH_URL?.trim() || process.env.EXPO_PUBLIC_AUTH_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") return null;
  return new URL(request.url).origin;
}
