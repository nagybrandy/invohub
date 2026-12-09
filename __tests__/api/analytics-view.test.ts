// __tests__/api/analytics-view.test.ts
jest.mock("@/lib/auth", () => ({ auth: { api: { getSession: jest.fn() } } }));

import { POST } from "@/app/api/analytics/view+api";
import { track } from "@/lib/analytics/track";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { auth } from "@/lib/auth";

const getSession = auth.api.getSession as unknown as jest.Mock;
const post = (body: unknown, ip = "1.1.1.1") =>
  POST(
    new Request("http://localhost/api/analytics/view", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  jest.clearAllMocks();
  resetRateLimitsForTests();
  getSession.mockResolvedValue(null);
});

describe("POST /api/analytics/view", () => {
  it("records an anonymous page_view for a public page, never with a user id", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    expect((await post({ path: "/arak?utm_source=google", platform: "web", utmSource: "google" })).status).toBe(204);
    expect(track).toHaveBeenCalledWith("page_view", { platform: "web" }, { page: "pricing", utmSource: "google" });
  });

  it("records screen_view for an app screen only with a session, linked to the user", async () => {
    await post({ path: "/invoices/abc", platform: "ios" });
    expect(track).not.toHaveBeenCalled();
    getSession.mockResolvedValue({ user: { id: "u1" } });
    await post({ path: "/invoices/abc", platform: "ios" });
    expect(track).toHaveBeenCalledWith("screen_view", { userId: "u1", platform: "ios" }, { screen: "invoice_detail" });
  });

  it("ignores junk input without an error", async () => {
    expect((await post("{")).status).toBe(204);
    expect((await post({ path: 5 })).status).toBe(204);
    expect((await post({ path: "/x", platform: "toaster" })).status).toBe(204);
    expect(track).toHaveBeenCalledTimes(1); // only the last one, with platform dropped
    expect(track).toHaveBeenLastCalledWith("page_view", {}, { page: "other" });
  });

  it("rate-limits per client address", async () => {
    for (let i = 0; i < 70; i++) await post({ path: "/" }, "9.9.9.9");
    expect((track as jest.Mock).mock.calls.length).toBeLessThanOrEqual(60);
  });
});
