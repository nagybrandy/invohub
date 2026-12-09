// __tests__/api/invoices/final-invoice-api.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));
jest.mock("@/lib/api/resolve-id-param", () => ({
  resolveIdParam: jest.fn(async (_req: Request, params: Promise<{ id: string }>) => (await params).id),
}));
jest.mock("@/lib/invoices/final-invoice-handler", () => ({
  performCreateFinalInvoice: jest.fn(),
  listOpenAdvanceOffers: jest.fn(),
}));

import { GET } from "@/app/api/invoices/open-advances+api";
import { POST } from "@/app/api/invoices/[id]/final-invoice+api";
import { requireSession } from "@/lib/api/session";
import { listOpenAdvanceOffers, performCreateFinalInvoice } from "@/lib/invoices/final-invoice-handler";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const mockSession = requireSession as jest.MockedFunction<typeof requireSession>;
const mockCreate = performCreateFinalInvoice as jest.MockedFunction<typeof performCreateFinalInvoice>;
const mockOffers = listOpenAdvanceOffers as jest.MockedFunction<typeof listOpenAdvanceOffers>;

function post(body?: unknown) {
  return POST(
    new Request("https://app.test/api/invoices/adv-1/final-invoice", {
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "adv-1" }) }
  );
}

describe("POST /api/invoices/[id]/final-invoice", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue({ user: { id: "user-1" } } as never);
  });

  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await post()).status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("201 with the draft, passing the session user and any extra advances", async () => {
    const draft = makeInvoice({ id: "fin-1", status: "draft" });
    mockCreate.mockResolvedValue({ ok: true, invoice: draft });
    const response = await post({ extraAdvanceIds: ["adv-2", 7] });
    expect(response.status).toBe(201);
    expect((await response.json()).invoice.id).toBe("fin-1");
    expect(mockCreate).toHaveBeenCalledWith("user-1", "adv-1", ["adv-2"]);
  });

  it("works with no body at all", async () => {
    mockCreate.mockResolvedValue({ ok: true, invoice: makeInvoice() });
    expect((await post()).status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith("user-1", "adv-1", []);
  });

  it("404 for a missing or foreign advance", async () => {
    mockCreate.mockResolvedValue({ ok: false, reason: "not_found" });
    expect((await post()).status).toBe(404);
  });

  it("409 alreadyDeducted when an advance was deducted before", async () => {
    mockCreate.mockResolvedValue({ ok: false, reason: "already_deducted", advanceInvoiceIds: ["adv-1"] });
    const response = await post();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "advanceAlreadyDeducted", advanceInvoiceIds: ["adv-1"] });
  });

  it("400 with the reason code for a non-advance / mismatch", async () => {
    mockCreate.mockResolvedValue({ ok: false, reason: "notAdvance" });
    const response = await post();
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("notAdvance");
  });
});

describe("GET /api/invoices/open-advances", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue({ user: { id: "user-1" } } as never);
  });

  const get = (qs: string) => GET(new Request(`https://app.test/api/invoices/open-advances${qs}`));

  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await get("?clientName=Acme&currency=HUF")).status).toBe(401);
  });

  it("returns the open offers scoped to the session user", async () => {
    mockOffers.mockResolvedValue([
      { id: "adv-1", invoiceNumber: "ELO-1", issueDate: "2026-03-01", currency: "HUF", gross: 127000, deductionLines: [] },
    ]);
    const response = await get("?clientId=c1&clientName=Acme%20Kft.&currency=HUF&invoiceId=fin-1");
    expect(response.status).toBe(200);
    expect((await response.json()).advances).toHaveLength(1);
    expect(mockOffers).toHaveBeenCalledWith(
      "user-1",
      { clientId: "c1", clientName: "Acme Kft.", currency: "HUF" },
      "fin-1"
    );
  });

  it("returns an empty list without querying when there is no partner yet", async () => {
    const response = await get("?currency=HUF");
    expect(response.status).toBe(200);
    expect((await response.json()).advances).toEqual([]);
    expect(mockOffers).not.toHaveBeenCalled();
  });

  it("defaults the currency to HUF", async () => {
    mockOffers.mockResolvedValue([]);
    await get("?clientName=Acme");
    expect(mockOffers).toHaveBeenCalledWith("user-1", { clientId: undefined, clientName: "Acme", currency: "HUF" }, undefined);
  });
});
