// app/api/admin/analytics+api.ts
// Admin dashboard data: KPIs, 30-day trends, feature usage, 90-day activation
// funnel, and the admin access log. Admin + e-mailed second factor only.
import { getAdminAccessLog, getAnalyticsOverview } from "@/lib/admin/analytics";
import { requireAdminWithStepUp } from "@/lib/admin/step-up";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const denied = await requireAdminWithStepUp(session);
  if (denied) return denied;

  const [overview, accessLog] = await Promise.all([getAnalyticsOverview(), getAdminAccessLog()]);
  return jsonResponse({ ...overview, accessLog });
}
