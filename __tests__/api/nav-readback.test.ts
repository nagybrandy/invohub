// POST /api/nav/readback — session-authenticated NAV read-back trigger.
/** @jest-environment node */
const mockRequireSession = jest.fn(async (_req: Request): Promise<{ user: { id: string } } | null> => ({
  user: { id: "u1" },
}));
jest.mock("@/lib/api/session", () => ({
  requireSession: (req: Request) => mockRequireSession(req),
  unauthorizedResponse: jest.fn(() => new Response("{}", { status: 401 })),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));

const mockGetInvoiceById = jest.fn();
jest.mock("@/lib/invoices/service", () => ({
  getInvoiceById: (...a: unknown[]) => mockGetInvoiceById(...a),
}));

const mockRunReadback = jest.fn();
jest.mock("@/lib/nav/readback-run", () => ({
  runNavReadback: (...a: unknown[]) => mockRunReadback(...a),
}));

import { POST } from "@/app/api/nav/readback+api";

function post(body: unknown) {
  return POST(new Request("http://localhost/api/nav/readback", { method: "POST", body: JSON.stringify(body) }));
}

describe("POST /api/nav/readback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "u1" } });
    mockGetInvoiceById.mockResolvedValue({ id: "inv-1" });
  });

  it("401 without a session", async () => {
    mockRequireSession.mockResolvedValue(null);
    expect((await post({ invoiceId: "inv-1" })).status).toBe(401);
  });

  it("400 without invoiceId, 404 for another user's invoice", async () => {
    expect((await post({})).status).toBe(400);
    mockGetInvoiceById.mockResolvedValue(null);
    expect((await post({ invoiceId: "x" })).status).toBe(404);
    expect(mockGetInvoiceById).toHaveBeenCalledWith("u1", "x");
  });

  it("returns the checked verdict", async () => {
    mockRunReadback.mockResolvedValue({ kind: "checked", status: "match", diffs: [] });
    const res = await post({ invoiceId: "inv-1" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "match", diffs: [] });
  });

  it("409 when the submission is not DONE, 422 in demo mode, 502 on NAV failure (machine-readable codes)", async () => {
    mockRunReadback.mockResolvedValueOnce({ kind: "notDone" });
    let res = await post({ invoiceId: "inv-1" });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("readbackNotDone");

    mockRunReadback.mockResolvedValueOnce({ kind: "unsupported" });
    res = await post({ invoiceId: "inv-1" });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("readbackUnsupported");

    mockRunReadback.mockResolvedValueOnce({ kind: "failed", error: "boom" });
    res = await post({ invoiceId: "inv-1" });
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("readbackFailed");
  });
});
