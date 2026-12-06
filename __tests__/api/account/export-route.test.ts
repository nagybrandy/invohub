// app/api/account/export+api.test.ts
const mockRequireActor = jest.fn();
jest.mock("@/lib/api/session", () => ({
  requireActor: (...a: unknown[]) => mockRequireActor(...a),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
}));

const mockRateLimit = jest.fn();
jest.mock("@/lib/api/rate-limit-shared", () => ({
  checkRateLimitShared: (...a: unknown[]) => mockRateLimit(...a),
}));

const mockBuild = jest.fn();
jest.mock("@/lib/account/data-export", () => ({
  buildAccountExport: (...a: unknown[]) => mockBuild(...a),
  exportFilename: () => "invohub-export-2026-12-06.json",
}));

import { GET } from "@/app/api/account/export+api";

const req = () => new Request("http://localhost/api/account/export");

describe("GET /api/account/export", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireActor.mockResolvedValue({ user: { id: "u1" } });
    mockRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockBuild.mockResolvedValue({ schemaVersion: 1, profile: { id: "u1" } });
  });

  it("requires a session", async () => {
    mockRequireActor.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(mockBuild).not.toHaveBeenCalled();
    expect(mockRateLimit).not.toHaveBeenCalled();
  });

  it("exports only the signed-in user's own account as an attachment", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(mockBuild).toHaveBeenCalledWith("u1", expect.any(Date));
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="invohub-export-2026-12-06.json"');
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(await res.json()).toEqual({ schemaVersion: 1, profile: { id: "u1" } });
  });

  it("uses a second user's id for a second user (no cross-account data)", async () => {
    mockRequireActor.mockResolvedValue({ user: { id: "u2" } });
    await GET(req());
    expect(mockBuild).toHaveBeenCalledWith("u2", expect.any(Date));
    expect(mockRateLimit.mock.calls[0][0]).toBe("account-export:u2");
  });

  it("rate-limits to 5 per hour per user with a 429 and Retry-After", async () => {
    await GET(req());
    expect(mockRateLimit).toHaveBeenCalledWith("account-export:u1", 5, 3_600_000);

    mockRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 1234 });
    const res = await GET(req());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("1234");
    expect(await res.json()).toMatchObject({ code: "rateLimited" });
    expect(mockBuild).toHaveBeenCalledTimes(1);
  });

  it("404s when the user row is gone", async () => {
    mockBuild.mockResolvedValue(null);
    expect((await GET(req())).status).toBe(404);
  });
});
