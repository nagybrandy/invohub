// POST /api/receipts/[id]/storno
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));
jest.mock("@/lib/api/resolve-id-param", () => ({
  resolveIdParam: jest.fn(async (_req: Request, params: Promise<{ id: string }>) => (await params).id),
}));
jest.mock("@/lib/receipts/service", () => ({ stornoReceipt: jest.fn() }));

import { POST } from "@/app/api/receipts/[id]/storno+api";
import { requireSession } from "@/lib/api/session";
import { stornoReceipt } from "@/lib/receipts/service";

const mockSession = requireSession as jest.Mock;
const mockStorno = stornoReceipt as jest.Mock;

function call(id = "r1") {
  return POST(new Request(`https://app.test/api/receipts/${id}/storno`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  });
}

describe("POST /api/receipts/[id]/storno", () => {
  beforeEach(() => jest.clearAllMocks());

  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(mockStorno).not.toHaveBeenCalled();
  });

  it("201 with the new sztornó receipt, scoped to the session user", async () => {
    mockSession.mockResolvedValue({ user: { id: "u1" } });
    mockStorno.mockResolvedValue({ ok: true, receipt: { id: "r2", receiptNumber: "NYG-2026-002" } });
    const res = await call();
    expect(res.status).toBe(201);
    expect((await res.json()).receipt.id).toBe("r2");
    expect(mockStorno).toHaveBeenCalledWith("u1", "r1");
  });

  it("404 for another account's receipt", async () => {
    mockSession.mockResolvedValue({ user: { id: "u2" } });
    mockStorno.mockResolvedValue({ ok: false, reason: "not_found" });
    expect((await call()).status).toBe(404);
  });

  it("409 when already cancelled", async () => {
    mockSession.mockResolvedValue({ user: { id: "u1" } });
    mockStorno.mockResolvedValue({ ok: false, reason: "already_cancelled" });
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("receiptAlreadyCancelled");
  });

  it("409 when the receipt is itself a sztornó", async () => {
    mockSession.mockResolvedValue({ user: { id: "u1" } });
    mockStorno.mockResolvedValue({ ok: false, reason: "is_storno" });
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("receiptIsStorno");
  });
});
