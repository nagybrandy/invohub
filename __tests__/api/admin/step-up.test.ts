// __tests__/api/admin/step-up.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/admin/step-up", () => ({
  sendAdminCode: jest.fn(),
  verifyAdminCode: jest.fn(),
  isStepUpValid: jest.fn(),
}));

import { GET, POST } from "@/app/api/admin/step-up+api";
import { isStepUpValid, sendAdminCode, verifyAdminCode } from "@/lib/admin/step-up";
import { requireSession } from "@/lib/api/session";

const session = requireSession as jest.Mock;
const admin = { user: { id: "admin-1", role: "admin", email: "a@example.test" }, session: { id: "sess-1" } };
const post = (body: unknown) =>
  POST(new Request("http://localhost/api/admin/step-up", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => jest.clearAllMocks());

describe("/api/admin/step-up", () => {
  it("401 without a session, 403 for a non-admin", async () => {
    session.mockResolvedValue(null);
    expect((await GET(new Request("http://localhost/api/admin/step-up"))).status).toBe(401);
    session.mockResolvedValue({ user: { id: "u", role: "entrepreneur" }, session: { id: "s" } });
    expect((await post({ action: "send" })).status).toBe(403);
    expect(sendAdminCode).not.toHaveBeenCalled();
  });

  it("GET reports whether this session is verified", async () => {
    session.mockResolvedValue(admin);
    (isStepUpValid as jest.Mock).mockResolvedValue(true);
    expect(await (await GET(new Request("http://localhost/api/admin/step-up"))).json()).toEqual({ verified: true });
    expect(isStepUpValid).toHaveBeenCalledWith("sess-1", "admin-1");
  });

  it("send mails the code to the signed-in admin's own address (never one from the body)", async () => {
    session.mockResolvedValue(admin);
    (sendAdminCode as jest.Mock).mockResolvedValue({ ok: true });
    const res = await post({ action: "send", email: "attacker@example.test" });
    expect(res.status).toBe(200);
    expect(sendAdminCode).toHaveBeenCalledWith({ userId: "admin-1", sessionId: "sess-1", email: "a@example.test" });
  });

  it("send answers 429 when asked too soon", async () => {
    session.mockResolvedValue(admin);
    (sendAdminCode as jest.Mock).mockResolvedValue({ ok: false, reason: "too_soon" });
    expect((await post({ action: "send" })).status).toBe(429);
  });

  it("verify passes the code through and maps failures to 400", async () => {
    session.mockResolvedValue(admin);
    (verifyAdminCode as jest.Mock).mockResolvedValueOnce({ ok: true });
    expect(await (await post({ action: "verify", code: "123456" })).json()).toEqual({ verified: true });
    expect(verifyAdminCode).toHaveBeenCalledWith("sess-1", "admin-1", "123456");
    (verifyAdminCode as jest.Mock).mockResolvedValueOnce({ ok: false, reason: "wrong_code" });
    const bad = await post({ action: "verify", code: "000000" });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "wrong_code" });
  });

  it("400 for a malformed body", async () => {
    session.mockResolvedValue(admin);
    expect((await post({ action: "verify", code: 5 })).status).toBe(400);
    expect((await post({ action: "nope" })).status).toBe(400);
  });
});
