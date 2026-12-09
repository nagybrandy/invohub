// app/api/invoices/[id]/storno+api.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));

jest.mock("@/lib/api/resolve-id-param", () => ({
  resolveIdParam: jest.fn(async (_req: Request, params: Promise<{ id: string }>) => (await params).id),
}));

jest.mock("@/lib/invoices/service", () => ({
  getInvoiceById: jest.fn(),
  createStornoInvoice: jest.fn(),
}));

jest.mock("@/lib/invoices/advance-store", () => ({ findDeductedAdvanceIds: jest.fn() }));

const mockAutoSubmit = jest.fn();
jest.mock("@/lib/nav/auto-submit", () => ({
  autoSubmitToNavOnFinalize: (...args: unknown[]) => mockAutoSubmit(...args),
}));

import { POST } from "@/app/api/invoices/[id]/storno+api";
import { requireSession } from "@/lib/api/session";
import { createStornoInvoice, getInvoiceById } from "@/lib/invoices/service";
import { findDeductedAdvanceIds } from "@/lib/invoices/advance-store";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const mockRequireSession = requireSession as jest.MockedFunction<typeof requireSession>;
const mockGetInvoice = getInvoiceById as jest.MockedFunction<typeof getInvoiceById>;
const mockCreateStorno = createStornoInvoice as jest.MockedFunction<typeof createStornoInvoice>;

const mockDeducted = findDeductedAdvanceIds as jest.MockedFunction<typeof findDeductedAdvanceIds>;

describe("POST /api/invoices/[id]/storno", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 409 advanceDeducted for an advance a live final invoice deducts, creating nothing", async () => {
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } } as never);
    mockGetInvoice.mockResolvedValue(makeInvoice({ id: "adv-1", documentType: "advance", status: "paid" }));
    mockDeducted.mockResolvedValue(new Set(["adv-1"]));
    const response = await POST(
      new Request("https://app.test/api/invoices/adv-1/storno", { method: "POST" }),
      { params: Promise.resolve({ id: "adv-1" }) }
    );
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("advanceDeducted");
    expect(mockCreateStorno).not.toHaveBeenCalled();
  });

  it("returns 400 for a proforma and never allocates a number (AC16)", async () => {
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } } as never);
    mockGetInvoice.mockResolvedValue(
      makeInvoice({ id: "proforma-1", documentType: "proforma", status: "proforma" })
    );

    const response = await POST(
      new Request("https://app.test/api/invoices/proforma-1/storno", { method: "POST" }),
      { params: Promise.resolve({ id: "proforma-1" }) }
    );

    expect(response.status).toBe(400);
    expect(mockCreateStorno).not.toHaveBeenCalled();
  });
});
