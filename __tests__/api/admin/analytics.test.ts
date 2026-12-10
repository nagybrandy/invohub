// __tests__/api/admin/analytics.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/admin/step-up", () => ({ requireAdminWithStepUp: jest.fn() }));
jest.mock("@/lib/admin/analytics", () => ({
  getAnalyticsOverview: jest.fn().mockResolvedValue({ kpis: { activeUsers30d: 3 } }),
  getAdminAccessLog: jest.fn().mockResolvedValue([]),
  getUserActivity: jest.fn().mockResolvedValue([{ name: "login" }]),
}));

import { GET as overview } from "@/app/api/admin/analytics+api";
import { GET as activity } from "@/app/api/admin/users/[id]/activity+api";
import { getUserActivity } from "@/lib/admin/analytics";
import { requireAdminWithStepUp } from "@/lib/admin/step-up";
import { track } from "@/lib/analytics/track";
import { requireSession } from "@/lib/api/session";

const session = requireSession as jest.Mock;
const gate = requireAdminWithStepUp as jest.Mock;
const admin = { user: { id: "admin-1", role: "admin" }, session: { id: "s" } };
const activityCall = (id: string) =>
  activity(new Request(`http://localhost/api/admin/users/${id}/activity`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  session.mockResolvedValue(admin);
  gate.mockResolvedValue(null);
});

describe("admin analytics API", () => {
  it("401 without a session; the step-up gate's refusal is returned as-is", async () => {
    session.mockResolvedValueOnce(null);
    expect((await overview(new Request("http://localhost/api/admin/analytics"))).status).toBe(401);
    gate.mockResolvedValueOnce(Response.json({ code: "admin_2fa_required" }, { status: 403 }));
    expect((await overview(new Request("http://localhost/api/admin/analytics"))).status).toBe(403);
    gate.mockResolvedValueOnce(Response.json({}, { status: 403 }));
    expect((await activityCall("u2")).status).toBe(403);
    expect(getUserActivity).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("overview returns KPIs and the access log", async () => {
    const body = await (await overview(new Request("http://localhost/api/admin/analytics"))).json();
    expect(body).toEqual({ kpis: { activeUsers30d: 3 }, accessLog: [] });
  });

  it("a user's timeline is returned and the view itself is logged under the admin", async () => {
    const body = await (await activityCall("u2")).json();
    expect(body).toEqual({ events: [{ name: "login" }] });
    expect(getUserActivity).toHaveBeenCalledWith("u2");
    expect(track).toHaveBeenCalledWith("admin_viewed_user_activity", {
      userId: "admin-1",
      actorId: "admin-1",
      entityId: "u2",
      platform: "web",
    });
  });
});
