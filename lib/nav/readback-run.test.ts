// lib/nav/readback-run.test.ts
// Orchestration of the queryInvoiceData read-back. NAV client, DB stores and
// credentials are all mocked — no network, no database.
import { runNavReadback } from "@/lib/nav/readback-run";
import { buildNavInvoiceXml } from "@/lib/nav/invoice-xml";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const mockGetCompanyByUserId = jest.fn();
jest.mock("@/lib/companies/service", () => ({
  getCompanyByUserId: (...a: unknown[]) => mockGetCompanyByUserId(...a),
}));

const mockBuildXml = jest.fn();
jest.mock("@/lib/nav/submit-outgoing", () => ({
  buildNavInvoiceXmlForSubmission: (...a: unknown[]) => mockBuildXml(...a),
}));

const mockList = jest.fn();
const mockRecord = jest.fn();
jest.mock("@/lib/nav/submission-store", () => ({
  listNavSubmissionRecords: (...a: unknown[]) => mockList(...a),
  recordNavReadback: (...a: unknown[]) => mockRecord(...a),
}));

const mockQueryInvoiceData = jest.fn();
const mockGetNavClient = jest.fn((_mode: string) => ({ queryInvoiceData: mockQueryInvoiceData }));
jest.mock("@/lib/nav/client", () => ({ getNavClient: (m: string) => mockGetNavClient(m) }));

const mockResolveCreds = jest.fn();
jest.mock("@/lib/nav/resolve-credentials", () => ({
  resolveNavCredentials: (...a: unknown[]) => mockResolveCreds(...a),
}));

const invoice = makeInvoice();
const ourXml = buildNavInvoiceXml(invoice, null);
const submission = (over: Record<string, unknown> = {}) => ({
  id: "sub-1",
  invoiceId: invoice.id,
  status: "done",
  mode: "test",
  transactionId: "TX1",
  ...over,
});

describe("runNavReadback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCompanyByUserId.mockResolvedValue({ navEnvironment: "test" });
    mockBuildXml.mockResolvedValue(ourXml);
    mockResolveCreds.mockReturnValue({ login: "l" });
    mockList.mockResolvedValue([submission()]);
  });

  it("records a match when NAV's stored data equals ours", async () => {
    mockQueryInvoiceData.mockResolvedValue({ found: true, invoiceDataXml: ourXml });
    const outcome = await runNavReadback("u1", invoice);
    expect(outcome).toEqual({ kind: "checked", status: "match", diffs: [] });
    expect(mockGetNavClient).toHaveBeenCalledWith("test");
    expect(mockQueryInvoiceData).toHaveBeenCalledWith({ login: "l" }, "INV-2026-001");
    expect(mockRecord).toHaveBeenCalledWith("sub-1", { status: "match", diffs: [] });
  });

  it("records a mismatch with the differing fields", async () => {
    const altered = ourXml.replace("<invoiceGrossAmount>254.00", "<invoiceGrossAmount>300.00");
    mockQueryInvoiceData.mockResolvedValue({ found: true, invoiceDataXml: altered });
    const outcome = await runNavReadback("u1", invoice);
    expect(outcome).toMatchObject({ kind: "checked", status: "mismatch" });
    expect(mockRecord).toHaveBeenCalledWith("sub-1", {
      status: "mismatch",
      diffs: [{ field: "grossAmount", expected: "254.00", actual: "300.00" }],
    });
  });

  it("records not_found when NAV has no such invoice", async () => {
    mockQueryInvoiceData.mockResolvedValue({ found: false });
    expect(await runNavReadback("u1", invoice)).toEqual({ kind: "checked", status: "not_found", diffs: [] });
    expect(mockRecord).toHaveBeenCalledWith("sub-1", { status: "not_found", diffs: [] });
  });

  it("does nothing unless NAV reports the submission DONE", async () => {
    mockList.mockResolvedValue([submission({ status: "processing" })]);
    expect(await runNavReadback("u1", invoice)).toEqual({ kind: "notDone" });
    expect(mockQueryInvoiceData).not.toHaveBeenCalled();
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("does nothing when there is no submission with a transaction id", async () => {
    mockList.mockResolvedValue([submission({ transactionId: null, status: "error" })]);
    expect(await runNavReadback("u1", invoice)).toEqual({ kind: "notDone" });
  });

  it("is unsupported in demo mode (the simulator stores nothing)", async () => {
    mockList.mockResolvedValue([submission({ mode: "demo" })]);
    expect(await runNavReadback("u1", invoice)).toEqual({ kind: "unsupported" });
    expect(mockQueryInvoiceData).not.toHaveBeenCalled();
  });

  it("returns a failure (and stores nothing) when the NAV call throws", async () => {
    mockQueryInvoiceData.mockRejectedValue(new Error("NAV down"));
    expect(await runNavReadback("u1", invoice)).toEqual({ kind: "failed", error: "NAV down" });
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("fails when NAV returns unparseable invoice data", async () => {
    mockQueryInvoiceData.mockResolvedValue({ found: true, invoiceDataXml: "<oops" });
    const outcome = await runNavReadback("u1", invoice);
    expect(outcome.kind).toBe("failed");
    expect(mockRecord).not.toHaveBeenCalled();
  });
});
