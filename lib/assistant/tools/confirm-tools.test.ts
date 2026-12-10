const mockGetInvoice = jest.fn();
const mockFinalize = jest.fn();
const mockAutoNav = jest.fn();
const mockSendEmail = jest.fn();
const mockRecipients = jest.fn();
const mockStorno = jest.fn();
const mockMarkPaid = jest.fn();
const mockCreateReceipt = jest.fn();
const mockCompany = jest.fn();
const mockCreatePending = jest.fn();

const mockOrigin = jest.fn();
jest.mock("@/lib/recurring/origin", () => ({ getRecurringOrigin: (...a: unknown[]) => mockOrigin(...a) }));
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/invoices/service", () => ({
  getInvoiceById: (...a: unknown[]) => mockGetInvoice(...a),
  finalizeInvoice: (...a: unknown[]) => mockFinalize(...a),
  markInvoicePaid: (...a: unknown[]) => mockMarkPaid(...a),
  listInvoices: jest.fn(),
}));
jest.mock("@/lib/nav/auto-submit", () => ({
  ...jest.requireActual("@/lib/nav/auto-submit"),
  autoSubmitToNavOnFinalize: (...a: unknown[]) => mockAutoNav(...a),
}));
jest.mock("@/lib/invoices/send-invoice-email", () => ({ sendInvoiceNotificationEmail: (...a: unknown[]) => mockSendEmail(...a) }));
jest.mock("@/lib/invoices/storno-handler", () => ({ performStorno: (...a: unknown[]) => mockStorno(...a) }));
jest.mock("@/lib/receipts/service", () => ({
  ...jest.requireActual("@/lib/receipts/service"),
  createReceipt: (...a: unknown[]) => mockCreateReceipt(...a),
}));
jest.mock("@/lib/companies/service", () => ({
  getCompanyByUserId: (...a: unknown[]) => mockCompany(...a),
  resolveInvoiceEmailRecipients: (...a: unknown[]) => mockRecipients(...a),
}));
jest.mock("@/lib/assistant/pending", () => ({
  ...jest.requireActual("@/lib/assistant/pending"),
  createPendingAction: (...a: unknown[]) => mockCreatePending(...a),
}));
jest.mock("@/lib/clients/service", () => ({ getClientById: jest.fn(), listClients: jest.fn() }));
jest.mock("@/lib/products/service", () => ({ listProducts: jest.fn() }));
jest.mock("@/lib/dashboard/summary", () => ({ getDashboardSummaryFromDb: jest.fn() }));
jest.mock("@/lib/company/search", () => ({ searchHungarianCompanies: jest.fn() }));

import { getTool } from "@/lib/assistant/registry";
import { addDaysIso, todayBudapestIso } from "@/lib/dates/iso-day";

const ctx = { userId: "acc-1", actorId: "me", conversationId: "conv-1" };
const t = (name: string) => getTool(name)!;

const line = { id: "l1", description: "Könyvelés", quantity: 1, unitPrice: 50000, vatRate: 27, vatCategory: "normal" };
function inv(over: Record<string, unknown> = {}) {
  return {
    id: "inv-1", invoiceNumber: "", documentType: "invoice", status: "draft", clientName: "DigitalConto Kft.",
    clientZipCode: "1051", clientCity: "Budapest", clientAddress: "Váci u. 1.", currency: "HUF",
    issueDate: "2026-12-04", dueDate: "2026-12-12", updatedAt: "2026-12-04T09:00:00.000Z", lineItems: [line], ...over,
  };
}
const issued = (over: Record<string, unknown> = {}) => inv({ status: "unpaid", invoiceNumber: "2026-7", ...over });

beforeEach(() => {
  jest.clearAllMocks();
  mockOrigin.mockResolvedValue(null);
  mockCompany.mockResolvedValue({ navEnvironment: "demo" });
  mockCreatePending.mockResolvedValue({ id: "p1", expiresAt: "2026-12-04T10:10:00.000Z" });
  mockGetInvoice.mockResolvedValue(inv());
  mockRecipients.mockResolvedValue(["billing@digitalconto.hu"]);
});

const SERVICES = () => [mockFinalize, mockAutoNav, mockSendEmail, mockStorno, mockMarkPaid, mockCreateReceipt];

describe("every confirm-level tool", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["issue_invoice", { id: "inv-1" }],
    ["send_invoice_email", { id: "inv-1" }],
    ["storno_invoice", { id: "inv-1" }],
    ["mark_invoice_paid", { id: "inv-1" }],
    ["create_receipt", { totalAmount: 5000, vatRate: 27 }],
  ];

  it.each(cases)("%s is confirm-level and has a commit + snapshot", (name) => {
    const tool = t(name);
    expect(tool.level).toBe("confirm");
    expect(typeof tool.commit).toBe("function");
    expect(typeof tool.snapshot).toBe("function");
  });

  it.each(cases)("%s only PREPARES: it stores a pending action and runs no service", async (name, args) => {
    mockGetInvoice.mockResolvedValue(name === "issue_invoice" ? inv() : issued());
    const out = (await t(name).execute(args as never, ctx)) as any;
    expect(out.status).toBe("awaiting_confirmation");
    expect(out.card).toMatchObject({ type: "confirm", pendingId: "p1" });
    expect(mockCreatePending).toHaveBeenCalledTimes(1);
    for (const s of SERVICES()) expect(s).not.toHaveBeenCalled();
    // The hint tells the model it must not claim the action happened.
    expect(out.hint).toMatch(/not (been )?(done|executed)|confirm/i);
  });

  it.each(cases)("%s rejects unknown / privileged fields", (name, args) => {
    for (const extra of [{ userId: "v" }, { status: "paid" }, { to: "evil@x.hu" }, { submitToNav: true }, { confirmed: true }]) {
      expect(t(name).parse({ ...args, ...extra }).ok).toBe(false);
    }
  });
});

describe("issue_invoice", () => {
  it("shows partner, total, due date and NAV mode on the card, and stores the resolved input and target state", async () => {
    mockCompany.mockResolvedValue({ navEnvironment: "demo" });
    const out = (await t("issue_invoice").execute({ id: "inv-1" }, ctx)) as any;
    expect(out.card.action).toBe("issue");
    expect(out.card.summary).toMatchObject({ clientName: "DigitalConto Kft.", gross: 63500, currency: "HUF", dueDate: "2026-12-12", willSubmitToNav: true, navMode: "demo" });
    const p = mockCreatePending.mock.calls[0][0];
    expect(p).toMatchObject({ conversationId: "conv-1", userId: "acc-1", tool: "issue_invoice", input: { id: "inv-1" } });
    expect(p.state).toMatchObject({ id: "inv-1", status: "draft", updatedAt: "2026-12-04T09:00:00.000Z" });
  });

  it("refuses a missing, already issued, or address-less draft without creating a pending action", async () => {
    mockGetInvoice.mockResolvedValueOnce(null);
    expect(((await t("issue_invoice").execute({ id: "x" }, ctx)) as any).status).toBe("not_found");
    mockGetInvoice.mockResolvedValueOnce(issued());
    expect(((await t("issue_invoice").execute({ id: "inv-1" }, ctx)) as any).status).toBe("not_draft");
    mockGetInvoice.mockResolvedValueOnce(inv({ clientAddress: undefined }));
    expect(((await t("issue_invoice").execute({ id: "inv-1" }, ctx)) as any)).toMatchObject({ status: "needs_info", missing: ["buyerAddress"] });
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  describe("recurring-origin draft", () => {
    const origin = { periodDate: "2026-11-30", templateId: "t1" };

    it("needs the teljesítés date first and creates no pending action", async () => {
      mockOrigin.mockResolvedValue(origin);
      mockGetInvoice.mockResolvedValueOnce(inv({ fulfillmentDate: undefined }));
      const out = (await t("issue_invoice").execute({ id: "inv-1" }, ctx)) as any;
      expect(out).toMatchObject({ status: "needs_info", missing: ["fulfillmentDate"] });
      expect(mockCreatePending).not.toHaveBeenCalled();
    });

    it("previews the reset issue date and the shifted due date on the card", async () => {
      mockOrigin.mockResolvedValue(origin);
      mockGetInvoice.mockResolvedValueOnce(inv({ issueDate: "2020-01-10", dueDate: "2020-01-18", fulfillmentDate: "2020-01-10" }));
      const out = (await t("issue_invoice").execute({ id: "inv-1" }, ctx)) as any;
      const today = todayBudapestIso();
      expect(out.card.summary.dueDate).toBe(addDaysIso(today, 8));
      expect(out.card.summary.dueDate).not.toBe("2020-01-18");
    });

    it("leaves an ordinary draft without a teljesítés date alone", async () => {
      mockGetInvoice.mockResolvedValueOnce(inv({ fulfillmentDate: undefined }));
      const out = (await t("issue_invoice").execute({ id: "inv-1" }, ctx)) as any;
      expect(out.card.action).toBe("issue");
    });
  });

  it("says plainly that a demo/test mode stays as configured: willSubmitToNav follows the company's mode", async () => {
    mockCompany.mockResolvedValue({ navEnvironment: "test", navUsername: undefined });
    const out = (await t("issue_invoice").execute({ id: "inv-1" }, ctx)) as any;
    expect(out.card.summary.navMode).toBe("test");
    expect(typeof out.card.summary.willSubmitToNav).toBe("boolean");
  });

  it("commit finalizes through finalizeInvoice and reports to NAV through the existing auto-submit", async () => {
    mockFinalize.mockResolvedValue({ ok: true, invoice: issued() });
    mockAutoNav.mockResolvedValue({ outcome: "submitted", submission: null });
    const out = await t("issue_invoice").commit!({ id: "inv-1" }, ctx);
    expect(mockFinalize).toHaveBeenCalledWith("acc-1", "inv-1");
    expect(mockAutoNav).toHaveBeenCalledWith("acc-1", expect.objectContaining({ status: "draft" }), expect.objectContaining({ invoiceNumber: "2026-7" }));
    expect(out).toEqual({ ok: true, summary: { invoiceNumber: "2026-7", status: "unpaid", nav: "submitted" } });
  });

  it("commit surfaces a service refusal and does not call NAV", async () => {
    mockFinalize.mockResolvedValue({ ok: false, reason: "company_profile_incomplete", missingFields: ["taxNumber"] });
    const out = await t("issue_invoice").commit!({ id: "inv-1" }, ctx);
    expect(out).toMatchObject({ ok: false, code: "company_profile_incomplete" });
    expect(mockAutoNav).not.toHaveBeenCalled();
  });

  it("snapshot reflects the target so an edit changes the hash; a vanished target gives null", async () => {
    const a = await t("issue_invoice").snapshot!({ id: "inv-1" }, ctx);
    mockGetInvoice.mockResolvedValue(inv({ updatedAt: "2026-12-04T09:30:00.000Z" }));
    const b = await t("issue_invoice").snapshot!({ id: "inv-1" }, ctx);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    mockGetInvoice.mockResolvedValue(null);
    expect(await t("issue_invoice").snapshot!({ id: "inv-1" }, ctx)).toBeNull();
  });
});

describe("send_invoice_email", () => {
  beforeEach(() => mockGetInvoice.mockResolvedValue(issued()));

  it("resolves the recipient on the server and shows it; the model cannot supply one", async () => {
    const out = (await t("send_invoice_email").execute({ id: "inv-1" }, ctx)) as any;
    expect(mockRecipients).toHaveBeenCalledWith("acc-1", "DigitalConto Kft.");
    expect(out.card.summary).toMatchObject({ recipients: ["billing@digitalconto.hu"], number: "2026-7" });
    expect(mockCreatePending.mock.calls[0][0].input).toEqual({ id: "inv-1", to: ["billing@digitalconto.hu"] });
  });

  it("refuses a draft (sending must never be a way to issue) and a missing recipient", async () => {
    mockGetInvoice.mockResolvedValueOnce(inv());
    expect(((await t("send_invoice_email").execute({ id: "inv-1" }, ctx)) as any).status).toBe("not_issued");
    mockRecipients.mockResolvedValueOnce([]);
    expect(((await t("send_invoice_email").execute({ id: "inv-1" }, ctx)) as any)).toMatchObject({ status: "needs_info", missing: ["recipientEmail"] });
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("commit sends to exactly the recipients that were shown, never finalizing (markSent:false)", async () => {
    mockSendEmail.mockResolvedValue({ ok: true, to: ["billing@digitalconto.hu"], cc: [], pdfAttached: true });
    const out = await t("send_invoice_email").commit!({ id: "inv-1", to: ["billing@digitalconto.hu"] }, ctx);
    expect(mockSendEmail).toHaveBeenCalledWith("acc-1", "inv-1", { to: ["billing@digitalconto.hu"], markSent: false });
    expect(out).toMatchObject({ ok: true, summary: { to: ["billing@digitalconto.hu"] } });
    expect(mockAutoNav).not.toHaveBeenCalled();
  });

  it("commit maps a send failure to a code", async () => {
    mockSendEmail.mockResolvedValue({ ok: false, code: "emailSendFailed", error: "smtp down" });
    expect(await t("send_invoice_email").commit!({ id: "inv-1", to: ["a@b.hu"] }, ctx)).toMatchObject({ ok: false, code: "emailSendFailed" });
  });
});

describe("storno_invoice", () => {
  it("prepares a card for an issued invoice and refuses drafts, proformas, storno documents and cancelled ones", async () => {
    mockGetInvoice.mockResolvedValue(issued());
    const out = (await t("storno_invoice").execute({ id: "inv-1" }, ctx)) as any;
    expect(out.card).toMatchObject({ action: "storno" });
    expect(out.card.summary).toMatchObject({ number: "2026-7", gross: 63500, willSubmitToNav: true });
    mockCreatePending.mockClear();
    for (const [over, status] of [
      [{ status: "draft", invoiceNumber: "" }, "not_issued"],
      [{ documentType: "proforma" }, "not_allowed"],
      [{ documentType: "storno" }, "not_allowed"],
      [{ status: "cancelled" }, "not_allowed"],
    ] as const) {
      mockGetInvoice.mockResolvedValueOnce(issued(over));
      expect(((await t("storno_invoice").execute({ id: "inv-1" }, ctx)) as any).status).toBe(status);
    }
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("commit goes through performStorno (which owns the NAV report)", async () => {
    mockStorno.mockResolvedValue({ ok: true, invoice: issued({ id: "s1", invoiceNumber: "2026-8", documentType: "storno" }), nav: { outcome: "submitted" } });
    const out = await t("storno_invoice").commit!({ id: "inv-1" }, ctx);
    expect(mockStorno).toHaveBeenCalledWith("acc-1", "inv-1");
    expect(mockAutoNav).not.toHaveBeenCalled();
    expect(out).toEqual({ ok: true, summary: { invoiceNumber: "2026-8", nav: "submitted" } });
  });

  it("commit maps refusals", async () => {
    mockStorno.mockResolvedValue({ ok: false, reason: "already_cancelled" });
    expect(await t("storno_invoice").commit!({ id: "inv-1" }, ctx)).toMatchObject({ ok: false, code: "already_cancelled" });
  });
});

describe("mark_invoice_paid", () => {
  beforeEach(() => mockGetInvoice.mockResolvedValue(issued()));

  it("resolves the amount (full outstanding by default) and the date into the stored input so the card matches the action", async () => {
    const out = (await t("mark_invoice_paid").execute({ id: "inv-1", paymentMethod: "transfer", paidAt: "2026-12-03" }, ctx)) as any;
    expect(out.card.summary).toMatchObject({ paidAmount: 63500, number: "2026-7" });
    expect(mockCreatePending.mock.calls[0][0].input).toEqual({ id: "inv-1", paymentMethod: "transfer", paidAt: "2026-12-03", paidAmount: 63500 });
  });

  it("subtracts what is already paid and refuses more than is outstanding", async () => {
    mockGetInvoice.mockResolvedValue(issued({ paidAmount: 10000 }));
    const out = (await t("mark_invoice_paid").execute({ id: "inv-1" }, ctx)) as any;
    expect(out.card.summary.paidAmount).toBe(53500);
    mockCreatePending.mockClear();
    expect(((await t("mark_invoice_paid").execute({ id: "inv-1", paidAmount: 999999 }, ctx)) as any).status).toBe("invalid");
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("refuses drafts, proformas and cancelled invoices", async () => {
    for (const over of [{ status: "draft", invoiceNumber: "" }, { documentType: "proforma" }, { status: "cancelled" }]) {
      mockGetInvoice.mockResolvedValueOnce(issued(over));
      expect(((await t("mark_invoice_paid").execute({ id: "inv-1" }, ctx)) as any).status).toMatch(/not_issued|not_allowed/);
    }
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("commit calls markInvoicePaid with exactly the stored input", async () => {
    mockMarkPaid.mockResolvedValue(issued({ status: "paid" }));
    const out = await t("mark_invoice_paid").commit!({ id: "inv-1", paymentMethod: "transfer", paidAt: "2026-12-03", paidAmount: 63500 }, ctx);
    expect(mockMarkPaid).toHaveBeenCalledWith("acc-1", "inv-1", { paymentMethod: "transfer", paidAt: "2026-12-03", paidAmount: 63500 });
    expect(out).toMatchObject({ ok: true, summary: { status: "paid" } });
    mockMarkPaid.mockResolvedValue(null);
    expect(await t("mark_invoice_paid").commit!({ id: "inv-1", paidAmount: 1 }, ctx)).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("create_receipt", () => {
  it("needs either lineItems (with VAT rates) or a total, never guessed", async () => {
    expect(((await t("create_receipt").execute({}, ctx)) as any)).toMatchObject({ status: "needs_info" });
    expect(t("create_receipt").parse({ lineItems: [{ description: "x", quantity: 1, unitPrice: 10 }] }).ok).toBe(false); // vatRate required
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("without a total or items it shows the receipt form, prefilled; the model only learns that a form is shown", async () => {
    const out = (await t("create_receipt").execute({ clientName: "Nagy Péter", currency: "EUR", paymentMethod: "card" }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown", hint: expect.stringContaining("ONE short sentence") });
    expect(out.card).toMatchObject({ type: "form", kind: "receipt", missing: ["totalAmount", "vatRate"], values: { mode: "total", vatRate: null, clientName: "Nagy Péter", currency: "HUF", paymentMethod: "card" } });
    expect(out.missing).toBeUndefined();
    expect(mockCreatePending).not.toHaveBeenCalled();
    expect(mockCreateReceipt).not.toHaveBeenCalled();
  });

  it("totalAmount together with lineItems is still refused, no form", async () => {
    const out = (await t("create_receipt").execute({ totalAmount: 5, lineItems: [{ description: "x", quantity: 1, unitPrice: 1, vatRate: 27 }] }, ctx)) as any;
    expect(out).toMatchObject({ status: "invalid" });
    expect(out.card).toBeUndefined();
  });

  it("prepares a receipt card with the total, its VAT rate and no NAV submission", async () => {
    const out = (await t("create_receipt").execute({ totalAmount: 5000, vatRate: 27, paymentMethod: "cash" }, ctx)) as any;
    expect(out.card).toMatchObject({ action: "receipt" });
    expect(out.card.summary).toMatchObject({ gross: 5000, vatRate: 27, currency: "HUF", willSubmitToNav: false });
    expect(mockCreatePending.mock.calls[0][0].input).toMatchObject({ totalAmount: 5000, vatRate: 27 });
    expect(mockCreateReceipt).not.toHaveBeenCalled();
  });

  // The NAV daily receipt report sums amounts per VAT rate; a VAT-registered company's
  // total without a rate would block the whole day (missing_vat_rate).
  it("a VAT-registered company's total without a VAT rate shows the form asking only for the rate", async () => {
    const out = (await t("create_receipt").execute({ totalAmount: 5000 }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card).toMatchObject({ kind: "receipt", missing: ["vatRate"], values: { mode: "total", totalAmount: 5000, vatRate: null } });
    expect(mockCreatePending).not.toHaveBeenCalled();
  });

  it("an AAM company's total needs no VAT rate (reported as Alanyi adómentes); a given rate is dropped", async () => {
    mockCompany.mockResolvedValue({ navEnvironment: "demo", vatExempt: true });
    const out = (await t("create_receipt").execute({ totalAmount: 5000, vatRate: 27 }, ctx)) as any;
    expect(out.card).toMatchObject({ action: "receipt" });
    expect(out.card.summary.vatRate).toBeUndefined();
    expect(mockCreatePending.mock.calls[0][0].input.vatRate).toBeUndefined();
    const form = (await t("create_receipt").execute({}, ctx)) as any;
    expect("vatRate" in form.card.values).toBe(false);
    expect(form.card.missing).toEqual(["totalAmount"]);
  });

  it("refuses a VAT rate that is not Hungarian", () => {
    expect(t("create_receipt").parse({ totalAmount: 5000, vatRate: 20 }).ok).toBe(false);
  });

  it("computes the gross from lines", async () => {
    const out = (await t("create_receipt").execute({ lineItems: [{ description: "x", quantity: 2, unitPrice: 1000, vatRate: 27 }] }, ctx)) as any;
    expect(out.card.summary.gross).toBe(2540);
  });

  it("commit creates the receipt via createReceipt with the stored input and no client receipt number", async () => {
    mockCreateReceipt.mockResolvedValue({ id: "r1", receiptNumber: "NY-1", totalAmount: 5000, currency: "HUF" });
    const out = await t("create_receipt").commit!({ totalAmount: 5000, currency: "HUF", paymentMethod: "cash" }, ctx);
    expect(mockCreateReceipt).toHaveBeenCalledWith("acc-1", { totalAmount: 5000, currency: "HUF", paymentMethod: "cash" });
    expect(out).toEqual({ ok: true, summary: { receiptNumber: "NY-1", totalAmount: 5000, currency: "HUF" } });
  });
});
