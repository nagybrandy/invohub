// __tests__/api/invoices/preview-layout-api.test.ts
// POST /api/invoices/preview/layout — the composer's display list: the unsaved
// payload drawn by the real renderers, returned as data. Real generate-pdf and
// pdfkit (only the session and the DB-backed context are mocked).
/** @jest-environment node */
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));

jest.mock("@/lib/invoices/build-pdf-context", () => ({
  buildInvoicePdfContext: jest.fn(),
}));

import { POST } from "@/app/api/invoices/preview/layout+api";
import { requireSession } from "@/lib/api/session";
import { buildInvoicePdfContext } from "@/lib/invoices/build-pdf-context";
import { DEFAULT_PDF_TEMPLATE } from "@/lib/invoices/pdf-template/defaults";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const mockRequireSession = requireSession as jest.MockedFunction<typeof requireSession>;
const mockBuildContext = buildInvoicePdfContext as jest.MockedFunction<typeof buildInvoicePdfContext>;

function post(body: unknown, raw = false) {
  return new Request("https://app.test/api/invoices/preview/layout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

describe("POST /api/invoices/preview/layout", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } } as never);
    mockBuildContext.mockImplementation(async (_userId, invoice) => ({
      invoice,
      company: { name: "Kovács Bt.", bankAccount: "10700024-12345678-51100005", logoUrl: PNG_DATA_URI },
      template: { ...DEFAULT_PDF_TEMPLATE, layout: "clean", logoMode: "own" },
    }));
  });

  it("returns 401 without a session and never builds a context", async () => {
    mockRequireSession.mockResolvedValue(null as never);
    const response = await POST(post({ invoice: makeInvoice() }));
    expect(response.status).toBe(401);
    expect(mockBuildContext).not.toHaveBeenCalled();
  });

  it("returns 400 on malformed JSON and on a payload without lineItems", async () => {
    expect((await POST(post("{nope", true))).status).toBe(400);
    expect((await POST(post({ invoice: { clientName: "x" } }))).status).toBe(400);
    expect(mockBuildContext).not.toHaveBeenCalled();
  });

  it("rejects a body over about 1 MB (Content-Length and the read body) with 413", async () => {
    const declared = new Request("https://app.test/api/invoices/preview/layout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": String(2 * 1024 * 1024) },
      body: "{}",
    });
    expect((await POST(declared)).status).toBe(413);
    const huge = JSON.stringify({ invoice: { lineItems: [], notes: "x".repeat(1_100_000) } });
    expect((await POST(post(huge, true))).status).toBe(413);
    expect(mockBuildContext).not.toHaveBeenCalled();
  });

  it("rejects a knownLogoHash longer than 128 characters with 400", async () => {
    const response = await POST(post({ invoice: makeInvoice(), knownLogoHash: "a".repeat(129) }));
    expect(response.status).toBe(400);
    const ok = await POST(post({ invoice: makeInvoice(), knownLogoHash: "a".repeat(128) }));
    expect(ok.status).toBe(200);
  });

  it("returns the display list: pages of ops, regions, fonts and the logo, uncached", async () => {
    const invoice = makeInvoice({ lineItems: [{ id: "l1", description: "Munka", quantity: 1, unitPrice: 1000, vatRate: 27, vatCategory: "normal" }] });
    const response = await POST(post({ invoice }));

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body.v).toBe(1);
    expect(body.pageSize.w).toBeCloseTo(595.28, 1);
    expect(body.pages).toHaveLength(1);
    expect(body.pages[0].some((op: { kind: string; text?: string }) => op.kind === "text" && op.text === "Munka")).toBe(true);
    expect(body.regions.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining(["buyer", "line:l1", "totals", "footer"]));
    expect(body.fonts.length).toBeGreaterThan(0);
    expect(body.logo.dataUri.startsWith("data:image/png;base64,")).toBe(true);
    expect(body.logo.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(body.unsupported).toBeUndefined();
    // rendered as an unnumbered draft for the session user, like the PDF preview
    const [userId, rendered] = mockBuildContext.mock.calls[0]!;
    expect(userId).toBe("user-1");
    expect(rendered).toMatchObject({ invoiceNumber: "", status: "draft" });
  });

  it("leaves the logo out when the client already holds that hash", async () => {
    const first = await (await POST(post({ invoice: makeInvoice() }))).json();
    const again = await (await POST(post({ invoice: makeInvoice(), knownLogoHash: first.logo.hash }))).json();
    expect(again.logo).toBeUndefined();
    expect(again.pages).toEqual(first.pages);

    const other = await (await POST(post({ invoice: makeInvoice(), knownLogoHash: "0000000000000000" }))).json();
    expect(other.logo.hash).toBe(first.logo.hash);
  });

  it("returns 500 with a generic message when rendering fails", async () => {
    mockBuildContext.mockRejectedValue(new Error("db down"));
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    const response = await POST(post({ invoice: makeInvoice() }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Preview could not be generated." });
    spy.mockRestore();
  });
});
