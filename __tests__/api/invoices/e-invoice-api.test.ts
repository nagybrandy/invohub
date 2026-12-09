// __tests__/api/invoices/e-invoice-api.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));

jest.mock("@/lib/api/resolve-id-param", () => ({
  resolveIdParam: jest.fn(async (_req: Request, params: Promise<{ id: string }>) => (await params).id),
}));

jest.mock("@/lib/invoices/e-invoice/generate", () => ({ generateEInvoice: jest.fn() }));

import { GET } from "@/app/api/invoices/[id]/e-invoice+api";
import { requireSession } from "@/lib/api/session";
import { generateEInvoice } from "@/lib/invoices/e-invoice/generate";

const mockSession = requireSession as jest.MockedFunction<typeof requireSession>;
const mockGenerate = generateEInvoice as jest.MockedFunction<typeof generateEInvoice>;

const req = () => new Request("http://localhost/api/invoices/inv-1/e-invoice");
const params = { params: Promise.resolve({ id: "inv-1" }) };

describe("GET /api/invoices/[id]/e-invoice", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue({ user: { id: "user-1" } } as never);
  });

  it("returns 401 without a session and never builds anything", async () => {
    mockSession.mockResolvedValue(null);
    const response = await GET(req(), params);
    expect(response.status).toBe(401);
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it("returns 404 for an invoice the user does not own", async () => {
    mockGenerate.mockResolvedValue({ ok: false, reason: "notFound" });
    const response = await GET(req(), params);
    expect(response.status).toBe(404);
    expect(mockGenerate).toHaveBeenCalledWith("user-1", "inv-1");
  });

  it("returns 422 with the problems when the invoice can't be an EN 16931 e-invoice", async () => {
    mockGenerate.mockResolvedValue({
      ok: false,
      reason: "incomplete",
      problems: [{ field: "seller.taxNumber", code: "missing" }],
    });
    const response = await GET(req(), params);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "eInvoiceIncomplete",
      code: "eInvoiceIncomplete",
      problems: [{ field: "seller.taxNumber", code: "missing" }],
    });
  });

  it("serves the UBL XML as a download", async () => {
    mockGenerate.mockResolvedValue({ ok: true, xml: "<Invoice/>", filename: "INV-1.ubl.xml" });
    const response = await GET(req(), params);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="INV-1.ubl.xml"');
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("<Invoice/>");
  });

  it("returns 500 with a code when generation throws", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockGenerate.mockRejectedValue(new Error("db down"));
    const response = await GET(req(), params);
    expect(response.status).toBe(500);
    expect((await response.json()).code).toBe("eInvoiceFailed");
  });
});
