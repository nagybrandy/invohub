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

/** Canonical production app host; used when production has neither env var set. */
export const PRODUCTION_APP_URL = "https://www.invohub.hu";

/**
 * Absolute base URL of the app for Stripe return URLs: BETTER_AUTH_URL, else
 * EXPO_PUBLIC_AUTH_BASE_URL, else (production) the canonical host. Never the
 * request in production (a proxy or Host header can influence it). The request
 * origin is a development convenience only.
 */
export function appBaseUrl(request: Request): string | null {
  const configured = process.env.BETTER_AUTH_URL?.trim() || process.env.EXPO_PUBLIC_AUTH_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") return PRODUCTION_APP_URL;
  return new URL(request.url).origin;
}
