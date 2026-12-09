// Route-level tests: real handlers + real reconcile service, with the session
// and the data layer (@/db-backed deps) mocked. No database, no network.
import { makeFake, CSV_OTP } from "@/lib/bank/__fixtures__/fake-deps";

let mockSession: unknown = null;
const mockFake = makeFake();

jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(async () => mockSession),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/bank/deps", () => ({ get defaultBankDeps() { return mockFake.deps; } }));
jest.mock("@/db", () => ({ db: {} }));

import { track } from "@/lib/analytics/track";
import { POST as importPost, GET as importsGet } from "@/app/api/bank/imports+api";
import { GET as summaryGet } from "@/app/api/bank/summary+api";
import { GET as listGet } from "@/app/api/bank/transactions+api";
import { GET as detailGet } from "@/app/api/bank/transactions/[id]+api";
import { POST as confirmPost } from "@/app/api/bank/transactions/[id]/confirm+api";
import { POST as rejectPost } from "@/app/api/bank/transactions/[id]/reject+api";
import { POST as ignorePost } from "@/app/api/bank/transactions/[id]/ignore+api";
import { POST as restorePost } from "@/app/api/bank/transactions/[id]/restore+api";
import { POST as undoPost } from "@/app/api/bank/matches/[id]/undo+api";

const A = { user: { id: "acct-a" } };
const B = { user: { id: "acct-b" } };
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const CSV = CSV_OTP([
  "2026.11.03.;2026.11.04.;127000;HUF;Minta Kft.;11773016-11111018-00000000;INV-2026-0014;TX-1",
]);

function uploadRequest(content: string, name = "s.csv", extra: Record<string, string> = {}) {
  const req = new Request("http://x/api/bank/imports", { method: "POST" });
  const file = { name, size: content.length, text: async () => content };
  (req as unknown as { formData: () => Promise<unknown> }).formData = async () => ({
    get: (k: string) => (k === "file" ? file : (extra[k] ?? null)),
  });
  return req;
}
const get = (path: string) => new Request(`http://x${path}`);
const postJson = (path: string, body: unknown) =>
  new Request(`http://x${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  mockSession = A;
  const f = makeFake();
  mockFake.state.txs.length = 0;
  mockFake.state.matches.length = 0;
  mockFake.state.events.length = 0;
  mockFake.state.imports.length = 0;
  mockFake.state.markPaidCalls.length = 0;
  mockFake.state.invoices.splice(0, mockFake.state.invoices.length, ...f.state.invoices);
});

describe("auth", () => {
  it("every bank route is 401 without a session", async () => {
    mockSession = null;
    const calls = [
      importPost(uploadRequest(CSV)),
      importsGet(get("/api/bank/imports")),
      summaryGet(get("/api/bank/summary")),
      listGet(get("/api/bank/transactions")),
      detailGet(get("/api/bank/transactions/t1"), params("t1")),
      confirmPost(postJson("/api/bank/transactions/t1/confirm", {}), params("t1")),
      rejectPost(postJson("/api/bank/transactions/t1/reject", {}), params("t1")),
      ignorePost(postJson("/api/bank/transactions/t1/ignore", {}), params("t1")),
      restorePost(postJson("/api/bank/transactions/t1/restore", {}), params("t1")),
      undoPost(postJson("/api/bank/matches/m1/undo", {}), params("m1")),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(401);
    expect(mockFake.state.txs).toHaveLength(0);
  });
});

describe("POST /api/bank/imports", () => {
  it("imports, auto-confirms the exact match, and is idempotent on re-upload", async () => {
    const first = await importPost(uploadRequest(CSV, "s.csv", { bank: "otp" }));
    expect(first.status).toBe(201);
    const body1 = await first.json();
    expect(body1.counts).toMatchObject({ total: 1, new: 1, duplicate: 0, autoConfirmed: 1 });

    const second = await importPost(uploadRequest(CSV, "s.csv", { bank: "otp" }));
    const body2 = await second.json();
    expect(body2.counts).toMatchObject({ total: 1, new: 0, duplicate: 1, autoConfirmed: 0 });
    expect(mockFake.state.txs).toHaveLength(1);
    expect(mockFake.state.markPaidCalls).toHaveLength(1);
    expect(mockFake.state.markPaidCalls[0].userId).toBe("acct-a");
  });

  it("records bank_import with format and counts only", async () => {
    (track as jest.Mock).mockClear();
    await importPost(uploadRequest(CSV, "s.csv", { bank: "otp" }));
    expect(track).toHaveBeenCalledWith("bank_import", { userId: "acct-a" }, { format: "csv", rowCount: 1, autoConfirmed: 1 });
  });

  it("unknown format is a 400 and nothing is stored", async () => {
    const res = await importPost(uploadRequest("Foo;Bar\n1;2"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("unknown_format");
    expect(mockFake.state.txs).toHaveLength(0);
    expect(mockFake.state.imports).toHaveLength(0);
  });

  it("oversized files are rejected before parsing", async () => {
    const req = uploadRequest("x");
    (req as unknown as { formData: () => Promise<unknown> }).formData = async () => ({
      get: () => ({ name: "big.csv", size: 6 * 1024 * 1024, text: async () => "" }),
    });
    const res = await importPost(req);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("too_large");
  });

  it("missing file is a 400", async () => {
    const req = new Request("http://x/api/bank/imports", { method: "POST" });
    (req as unknown as { formData: () => Promise<unknown> }).formData = async () => ({ get: () => null });
    expect((await importPost(req)).status).toBe(400);
  });
});

describe("account scoping", () => {
  async function seed() {
    await importPost(
      uploadRequest(
        CSV_OTP(["2026.11.03.;2026.11.04.;50000;HUF;Minta Kft.;;INV-2026-0014;TX-9"]),
        "s.csv",
        { bank: "otp" }
      )
    );
    return mockFake.state.txs[0].id;
  }

  it("another account sees nothing and gets 404 on every id route", async () => {
    const txId = await seed();
    const matchId = mockFake.state.matches[0].id;
    mockSession = B;
    const list = await (await listGet(get("/api/bank/transactions"))).json();
    expect(list.transactions).toHaveLength(0);
    expect((await detailGet(get(`/api/bank/transactions/${txId}`), params(txId))).status).toBe(404);
    const body = { allocations: [{ invoiceId: "i1", amount: "100.00" }] };
    expect((await confirmPost(postJson("/c", body), params(txId))).status).toBe(404);
    expect((await rejectPost(postJson("/r", { invoiceId: "i1" }), params(txId))).status).toBe(404);
    expect((await ignorePost(postJson("/i", {}), params(txId))).status).toBe(404);
    expect((await restorePost(postJson("/s", {}), params(txId))).status).toBe(404);
    expect((await undoPost(postJson("/u", {}), params(matchId))).status).toBe(404);
    expect(mockFake.state.markPaidCalls).toHaveLength(0);
    expect(mockFake.state.txs[0].status).toBe("needs_review");
  });

  it("ignore stores a valid reason in the audit event and rejects an unknown one", async () => {
    const txId = await seed();
    expect((await ignorePost(postJson("/i", { reason: "bogus" }), params(txId))).status).toBe(400);
    expect(mockFake.state.txs[0].status).toBe("needs_review");
    expect((await ignorePost(postJson("/i", { reason: "private" }), params(txId))).status).toBe(200);
    const ev = mockFake.state.events.find((e: { action: string }) => e.action === "ignored");
    expect(JSON.parse(ev.detail ?? "{}")).toMatchObject({ reason: "private" });
  });

  it("confirm validates the body, then records a partial payment as the real actor", async () => {
    const txId = await seed();
    expect((await confirmPost(postJson("/c", { allocations: [] }), params(txId))).status).toBe(400);
    mockSession = { user: { id: "acct-a" }, scope: { actorId: "person-1", accountId: "acct-a", role: "accountant" } };
    const ok = await confirmPost(
      postJson("/c", { allocations: [{ invoiceId: "i1", amount: "500.00" }] }),
      params(txId)
    );
    expect(ok.status).toBe(200);
    expect(mockFake.state.matches[0]).toMatchObject({ decision: "confirmed", decidedByUserId: "person-1", kind: "partial" });
    expect(mockFake.state.invoices[0].status).toBe("partially_paid");
    // second confirm: 409
    const again = await confirmPost(postJson("/c", { allocations: [{ invoiceId: "i1", amount: "500.00" }] }), params(txId));
    expect(again.status).toBe(409);
  });

  it("list filter validates status; detail returns candidates; undo works", async () => {
    await importPost(uploadRequest(CSV, "s.csv", { bank: "otp" }));
    expect((await listGet(get("/api/bank/transactions?status=bogus"))).status).toBe(400);
    const list = await (await listGet(get("/api/bank/transactions?status=auto_confirmed"))).json();
    expect(list.transactions).toHaveLength(1);
    const summary = await (await summaryGet(get("/api/bank/summary"))).json();
    expect(summary).toMatchObject({ needsReview: 0 });
    const undo = await undoPost(postJson("/u", {}), params(mockFake.state.matches[0].id));
    expect(undo.status).toBe(200);
    expect(mockFake.state.invoices[0].status).toBe("sent");
  });
});
