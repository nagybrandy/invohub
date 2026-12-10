// The receipt form submit: no model call, NOTHING is issued (only the confirm card is prepared),
// ownership from the stored card, idempotent on formId. Same machinery as the partner form.
const mockGetConversation = jest.fn();
const mockClaim = jest.fn();
const mockRelease = jest.fn();
const mockComplete = jest.fn();
const mockAppend = jest.fn();
const mockLog = jest.fn();
const mockExecute = jest.fn();
const mockCreateReceipt = jest.fn();
const mockReopen = jest.fn();
const mockGetPending = jest.fn();

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/assistant/store", () => ({
  getConversation: (...a: unknown[]) => mockGetConversation(...a),
  claimFormSubmission: (...a: unknown[]) => mockClaim(...a),
  releaseFormSubmission: (...a: unknown[]) => mockRelease(...a),
  reopenFormSubmission: (...a: unknown[]) => mockReopen(...a),
  completeFormSubmission: (...a: unknown[]) => mockComplete(...a),
  FORM_CLAIM_STALE_MS: 120000,
  appendMessages: (...a: unknown[]) => mockAppend(...a),
  logAction: (...a: unknown[]) => mockLog(...a),
}));
jest.mock("@/lib/assistant/tools/confirm-tools", () => ({
  createReceiptTool: { ...jest.requireActual("@/lib/assistant/tools/confirm-tools").createReceiptTool, execute: (...a: unknown[]) => mockExecute(...a) },
}));
jest.mock("@/lib/receipts/service", () => ({
  ...jest.requireActual("@/lib/receipts/service"),
  createReceipt: (...a: unknown[]) => mockCreateReceipt(...a),
}));
jest.mock("@/lib/assistant/pending", () => ({ getPendingAction: (...a: unknown[]) => mockGetPending(...a) }));
jest.mock("@/lib/clients/service", () => ({ getClientById: jest.fn(), createClient: jest.fn() }));
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: jest.fn() }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn() }));
jest.mock("@/lib/invoices/create-from-payload", () => ({ createInvoiceFromPayload: jest.fn(), updateDraftInvoiceFromPayload: jest.fn() }));
jest.mock("@/lib/recurring/origin", () => ({ getRecurringOrigin: jest.fn() }));
jest.mock("@/lib/nav/auto-submit", () => ({ ...jest.requireActual("@/lib/nav/auto-submit"), autoSubmitToNavOnFinalize: jest.fn() }));
jest.mock("@/lib/invoices/send-invoice-email", () => ({ sendInvoiceNotificationEmail: jest.fn() }));
jest.mock("@/lib/invoices/storno-handler", () => ({ performStorno: jest.fn() }));
jest.mock("@/lib/products/service", () => ({ listProducts: jest.fn() }));
jest.mock("@/lib/dashboard/summary", () => ({ getDashboardSummaryFromDb: jest.fn() }));
jest.mock("@/lib/company/search", () => ({ searchHungarianCompanies: jest.fn() }));

import { submitAssistantForm, submitInvoiceForm } from "@/lib/assistant/form-submit";
import type { ConfirmCardData, FormCardData, ReceiptFormValues } from "@/lib/assistant/cards";

const scope = { userId: "acc-1", actorId: undefined as string | undefined, role: "entrepreneur", conversationId: "conv-1" };
const lineValues: ReceiptFormValues = {
  mode: "lines",
  lineItems: [{ description: " Hajvágás ", quantity: 2, unit: "db", unitPrice: 5000, vatRate: 27 }, { description: "Gél", quantity: 1, unit: "", unitPrice: 1000, vatRate: 5 }],
  totalAmount: 999,
  paymentMethod: "card",
  currency: "HUF",
  clientName: " Nagy Péter ",
};
const totalValues: ReceiptFormValues = { mode: "total", lineItems: [{ description: "ignored", quantity: 1, unit: "db", unitPrice: 1, vatRate: 27 }], totalAmount: 6350, paymentMethod: "cash", currency: "HUF" };
const receiptCard = (): FormCardData => ({ type: "form", kind: "receipt", formId: "rf-1", values: { mode: "total", lineItems: [], totalAmount: null, paymentMethod: "cash", currency: "HUF" }, missing: ["totalAmount"], options: { currencies: ["HUF", "EUR"] } });
const confirm: ConfirmCardData = { type: "confirm", pendingId: "p1", action: "receipt", expiresAt: "2099-12-08T10:00:00.000Z", summary: { gross: 6350, currency: "HUF", willSubmitToNav: false } };

const conv = (messages: any[]) => ({ id: "conv-1", title: null, pending: {}, messages: messages.map((m) => ({ createdAt: new Date(), content: "", ...m })) });
const withForm = () => conv([{ role: "assistant", ui: { cards: [receiptCard()] } }]);

beforeEach(() => {
  jest.resetAllMocks();
  mockGetConversation.mockResolvedValue(withForm());
  mockClaim.mockResolvedValue(true);
  mockComplete.mockResolvedValue(undefined);
  mockAppend.mockResolvedValue(undefined);
  mockReopen.mockResolvedValue(undefined);
  mockExecute.mockResolvedValue({ status: "awaiting_confirmation", card: confirm });
});

describe("submitAssistantForm: receipt", () => {
  it("a total receipt: runs create_receipt's execute with the gross total and issues NOTHING", async () => {
    const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
    expect(out).toMatchObject({ ok: true, duplicate: false, notice: "formReceiptReady", cards: [confirm] });
    expect(mockCreateReceipt).not.toHaveBeenCalled();
    const [input, ctx] = mockExecute.mock.calls[0];
    expect(input).toEqual({ currency: "HUF", paymentMethod: "cash", totalAmount: 6350 });
    expect(ctx).toMatchObject({ userId: "acc-1", conversationId: "conv-1", role: "entrepreneur" });
  });

  it("a total receipt of a VAT-registered company passes its VAT rate to create_receipt", async () => {
    await submitAssistantForm({ ...scope, formId: "rf-1", values: { ...totalValues, vatRate: 18 } });
    expect(mockExecute.mock.calls[0][0]).toEqual({ currency: "HUF", paymentMethod: "cash", totalAmount: 6350, vatRate: 18 });
  });

  it("a lines receipt maps trimmed rows (net prices, VAT rate each), drops the total and an empty unit", async () => {
    await submitAssistantForm({ ...scope, formId: "rf-1", values: lineValues });
    expect(mockExecute.mock.calls[0][0]).toEqual({
      currency: "HUF",
      paymentMethod: "card",
      clientName: "Nagy Péter",
      lineItems: [{ description: "Hajvágás", quantity: 2, unitPrice: 5000, vatRate: 27, unit: "db" }, { description: "Gél", quantity: 1, unitPrice: 1000, vatRate: 5 }],
    });
  });

  it("claims before preparing and stores the result message with the formId", async () => {
    await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
    expect(mockClaim).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "conv-1", formId: "rf-1", ui: { formSubmit: { formId: "rf-1", values: totalValues } } }));
    expect(mockClaim.mock.invocationCallOrder[0]).toBeLessThan(mockExecute.mock.invocationCallOrder[0]);
    expect(mockComplete).toHaveBeenCalledWith("rf-1", "p1", "resultRef");
    expect(mockComplete.mock.invocationCallOrder[0]).toBeLessThan(mockAppend.mock.invocationCallOrder[0]);
    expect(mockAppend).toHaveBeenCalledWith("conv-1", [expect.objectContaining({ role: "assistant" })], undefined, { formId: "rf-1", cards: [confirm], notice: "formReceiptReady" });
    expect(mockLog).toHaveBeenCalledWith(expect.objectContaining({ tool: "form:receipt", outcome: "ok" }));
  });

  it("invalid values return the shared {path, code} list; no claim, nothing prepared", async () => {
    const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: { ...lineValues, lineItems: [{ ...lineValues.lineItems[0], vatRate: 20, quantity: 0 }] } });
    expect(out).toEqual({ ok: false, code: "invalid", errors: [{ path: "lineItems[0].quantity", code: "mustBePositive" }, { path: "lineItems[0].vatRate", code: "notAllowed" }] });
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("refuses unknown keys, also inside a row", async () => {
    for (const values of [{ ...totalValues, userId: "other" }, { ...lineValues, lineItems: [{ ...lineValues.lineItems[0], vatCategory: "AAM" }] }]) {
      expect(await submitAssistantForm({ ...scope, formId: "rf-1", values })).toEqual({ ok: false, code: "invalid", errors: [{ path: "", code: "invalid" }] });
    }
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("the tool refusing the input (validateReceiptInput message) is a general 422 and frees the form", async () => {
    mockExecute.mockResolvedValue({ status: "invalid", message: "currency must be a three-letter ISO code (HUF, EUR, USD, GBP, …)." });
    const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
    expect(out).toEqual({ ok: false, code: "invalid", errors: [{ path: "", code: "rejected" }] });
    expect(mockRelease).toHaveBeenCalledWith("rf-1");
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("a failing preparation releases the claim so the user can retry", async () => {
    mockExecute.mockRejectedValue(new Error("db down"));
    await expect(submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues })).rejects.toThrow("db down");
    expect(mockRelease).toHaveBeenCalledWith("rf-1");
  });

  it("replay: the earlier result is returned, nothing is prepared again", async () => {
    mockGetConversation.mockResolvedValue(
      conv([
        { role: "assistant", ui: { cards: [receiptCard()] } },
        { role: "user", ui: { formSubmit: { formId: "rf-1", values: totalValues } } },
        { role: "assistant", ui: { formId: "rf-1", cards: [confirm], notice: "formReceiptReady" } },
      ]),
    );
    const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
    expect(out).toMatchObject({ ok: true, duplicate: true, notice: "formReceiptReady", cards: [confirm] });
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it("a lost claim race and a fresh unfinished claim are 'in progress'", async () => {
    mockClaim.mockResolvedValue(false);
    expect(await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues })).toEqual({ ok: false, code: "in_progress" });
    mockGetConversation.mockResolvedValue(conv([{ role: "assistant", ui: { cards: [receiptCard()] } }, { role: "user", ui: { formSubmit: { formId: "rf-1", values: totalValues } } }]));
    expect(await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues })).toEqual({ ok: false, code: "in_progress" });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  describe("completed claim without a result message (append failed)", () => {
    const completed = () => conv([{ role: "assistant", ui: { cards: [receiptCard()] } }, { role: "user", ui: { formSubmit: { formId: "rf-1", values: totalValues, resultRef: "p1" } } }]);
    const pendingRow = (over: Record<string, unknown> = {}) => ({
      id: "p1",
      status: "pending",
      expiresAt: new Date(Date.now() + 5 * 60_000),
      input: { currency: "HUF", paymentMethod: "card", clientName: "Nagy Péter", lineItems: [{ description: "x", quantity: 2, unitPrice: 1000, vatRate: 27 }] },
      ...over,
    });

    it("rebuilds the confirm card from the stored pending action; no second pending action", async () => {
      mockGetConversation.mockResolvedValue(completed());
      mockGetPending.mockResolvedValue(pendingRow());
      const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
      expect(mockGetPending).toHaveBeenCalledWith("p1", "acc-1");
      expect(out).toMatchObject({ ok: true, duplicate: true, notice: "formReceiptReady" });
      const card = (out as { cards: ConfirmCardData[] }).cards[0];
      expect(card).toMatchObject({ type: "confirm", pendingId: "p1", action: "receipt", summary: { gross: 2540, currency: "HUF", willSubmitToNav: false, clientName: "Nagy Péter" } });
      expect(mockExecute).not.toHaveBeenCalled();
      expect(mockClaim).not.toHaveBeenCalled();
    });

    it("an EXPIRED pending action is prepared again (claim reopened, new pending)", async () => {
      mockGetConversation.mockResolvedValue(completed());
      mockGetPending.mockResolvedValue(pendingRow({ status: "expired" }));
      const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
      expect(mockReopen).toHaveBeenCalledWith("rf-1", "p1");
      expect(mockExecute).toHaveBeenCalledTimes(1);
      expect(out).toMatchObject({ ok: true, duplicate: false, cards: [confirm] });
    });
  });

  it("a result message whose confirm card has expired is prepared again", async () => {
    const old = { ...confirm, pendingId: "old", expiresAt: new Date(Date.now() - 60_000).toISOString() };
    mockGetConversation.mockResolvedValue(
      conv([
        { role: "assistant", ui: { cards: [receiptCard()] } },
        { role: "user", ui: { formSubmit: { formId: "rf-1", values: totalValues, resultRef: "old" } } },
        { role: "assistant", ui: { formId: "rf-1", cards: [old], notice: "formReceiptReady" } },
      ]),
    );
    mockGetPending.mockResolvedValue({ id: "old", status: "expired", expiresAt: new Date(Date.now() - 60_000), input: {} });
    const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
    expect(mockReopen).toHaveBeenCalledWith("rf-1", "old");
    expect(out).toMatchObject({ ok: true, duplicate: false, cards: [confirm] });
  });

  it("an ISSUED receipt (pending action confirmed) is never prepared again, even after its card expired", async () => {
    const old = { ...confirm, pendingId: "old", expiresAt: new Date(Date.now() - 60_000).toISOString() };
    mockGetConversation.mockResolvedValue(
      conv([
        { role: "assistant", ui: { cards: [receiptCard()] } },
        { role: "user", ui: { formSubmit: { formId: "rf-1", values: totalValues, resultRef: "old" } } },
        { role: "assistant", ui: { formId: "rf-1", cards: [old], notice: "formReceiptReady" } },
      ]),
    );
    mockGetPending.mockResolvedValue({ id: "old", status: "confirmed", expiresAt: new Date(Date.now() - 60_000), input: {} });
    const out = await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues });
    expect(mockReopen).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
    expect(out).toMatchObject({ ok: true, duplicate: true, cards: [old] });
  });

  it("the result message failing after the confirm card exists does not fail the submit", async () => {
    mockAppend.mockRejectedValue(new Error("x"));
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues })).toMatchObject({ ok: true, notice: "formReceiptReady" });
  });

  it("a forged formId, a foreign conversation, or a form of another kind is 'not found' / a shape error", async () => {
    expect(await submitAssistantForm({ ...scope, formId: "forged", values: totalValues })).toEqual({ ok: false, code: "not_found" });
    mockGetConversation.mockResolvedValue(null);
    expect(await submitAssistantForm({ ...scope, formId: "rf-1", values: totalValues })).toEqual({ ok: false, code: "not_found" });
    // A partner body posted against the receipt form never reaches the tool.
    mockGetConversation.mockResolvedValue(withForm());
    expect(await submitAssistantForm({ ...scope, formId: "rf-1", values: { clientType: "private", name: "X" } })).toMatchObject({ ok: false, code: "invalid" });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("an invoice or partner form id is not a receipt: the receipt values never run create_receipt for it", async () => {
    const partner: FormCardData = { type: "form", kind: "partner", formId: "pf-1", values: { clientType: "private", name: "X", country: "HU" }, missing: [] };
    mockGetConversation.mockResolvedValue(conv([{ role: "assistant", ui: { cards: [partner] } }]));
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values: totalValues });
    expect(out).toMatchObject({ ok: false, code: "invalid" });
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockCreateReceipt).not.toHaveBeenCalled();
  });

  it("the invoice-only entry point does not see a receipt form (kind mismatch -> not found)", async () => {
    expect(await submitInvoiceForm({ ...scope, formId: "rf-1", values: totalValues })).toEqual({ ok: false, code: "not_found" });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("scopes the conversation lookup to the account and actor", async () => {
    await submitAssistantForm({ ...scope, actorId: "act-1", formId: "rf-1", values: totalValues });
    expect(mockGetConversation).toHaveBeenCalledWith("conv-1", "acc-1", "act-1");
  });
});
