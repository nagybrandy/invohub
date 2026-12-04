// POST /api/assistant/confirm: the ONLY place a prepared action is executed.
// confirm logic is mocked here (it has its own tests); this covers the HTTP gates.
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/assistant/confirm", () => ({
  confirmPendingAction: jest.fn(),
  cancelPendingAction: jest.fn(),
}));

import { POST } from "@/app/api/assistant/confirm+api";
import { requireSession } from "@/lib/api/session";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { cancelPendingAction, confirmPendingAction } from "@/lib/assistant/confirm";

const mockSession = requireSession as jest.Mock;
const mockConfirm = confirmPendingAction as jest.Mock;
const mockCancel = cancelPendingAction as jest.Mock;

const ENV = ["ASSISTANT_ENABLED", "ASSISTANT_ALLOWED_ACCOUNTS"];
const saved: Record<string, string | undefined> = {};

function post(body: unknown) {
  return POST(new Request("http://localhost/api/assistant/confirm", { method: "POST", body: JSON.stringify(body) }));
}

beforeEach(() => {
  jest.clearAllMocks();
  resetRateLimitsForTests();
  for (const k of ENV) saved[k] = process.env[k];
  process.env.ASSISTANT_ENABLED = "true";
  process.env.ASSISTANT_ALLOWED_ACCOUNTS = "acc-1";
  mockSession.mockResolvedValue({ user: { id: "acc-1", email: "a@b.hu" }, scope: { actorId: "me" } });
});
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("POST /api/assistant/confirm", () => {
  it("401 without a session and runs nothing", async () => {
    mockSession.mockResolvedValue(null);
    expect((await post({ pendingId: "p1" })).status).toBe(401);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it("404 when the assistant is off for this account (kill switch applies to confirm too)", async () => {
    delete process.env.ASSISTANT_ENABLED;
    expect((await post({ pendingId: "p1" })).status).toBe(404);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it("400 on a missing or non-string pendingId, or an unknown decision", async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ pendingId: 5 })).status).toBe(400);
    expect((await post({ pendingId: "p1", decision: "maybe" })).status).toBe(400);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it("confirms for the SESSION account only, ignoring any userId in the body", async () => {
    mockConfirm.mockResolvedValue({ ok: true, tool: "issue_invoice", result: { invoiceNumber: "2026-1", nav: "submitted" } });
    const res = await post({ pendingId: "p1", userId: "victim" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, tool: "issue_invoice", result: { invoiceNumber: "2026-1", nav: "submitted" } });
    expect(mockConfirm).toHaveBeenCalledWith({ userId: "acc-1", actorId: "me", pendingId: "p1" });
  });

  it.each([
    ["not_found", 404],
    ["expired", 410],
    ["changed_since", 409],
    ["not_pending", 409],
    ["action_failed", 422],
  ])("maps %s to HTTP %i", async (code, status) => {
    mockConfirm.mockResolvedValue({ ok: false, code, reason: "x" });
    const res = await post({ pendingId: "p1" });
    expect(res.status).toBe(status);
    expect((await res.json()).code).toBe(code);
  });

  it("a replay answers 200 with replayed:true", async () => {
    mockConfirm.mockResolvedValue({ ok: true, replayed: true, tool: "issue_invoice", result: null });
    const res = await post({ pendingId: "p1" });
    expect(res.status).toBe(200);
    expect((await res.json()).replayed).toBe(true);
  });

  it("decision:cancel cancels instead of executing", async () => {
    mockCancel.mockResolvedValue({ ok: true });
    const res = await post({ pendingId: "p1", decision: "cancel" });
    expect(res.status).toBe(200);
    expect(mockCancel).toHaveBeenCalledWith({ userId: "acc-1", pendingId: "p1" });
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it("is rate limited per account", async () => {
    mockConfirm.mockResolvedValue({ ok: false, code: "not_found" });
    let last = 200;
    for (let i = 0; i < 40; i++) last = (await post({ pendingId: "p1" })).status;
    expect(last).toBe(429);
  });

  it("500-class failures are generic", async () => {
    mockConfirm.mockRejectedValue(new Error("db password=hunter2"));
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await post({ pendingId: "p1" });
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
  });
});
