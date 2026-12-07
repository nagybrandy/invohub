// The form submit path: no model call, a DRAFT only, ownership re-checked, idempotent on formId.
const mockGetConversation = jest.fn();
const mockClaim = jest.fn();
const mockRelease = jest.fn();
const mockAppend = jest.fn();
const mockLog = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockGetClient = jest.fn();
const mockGetInvoice = jest.fn();
const mockGetCompany = jest.fn();

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/assistant/store", () => ({
  getConversation: (...a: unknown[]) => mockGetConversation(...a),
  claimFormSubmission: (...a: unknown[]) => mockClaim(...a),
  releaseFormSubmission: (...a: unknown[]) => mockRelease(...a),
  appendMessages: (...a: unknown[]) => mockAppend(...a),
  logAction: (...a: unknown[]) => mockLog(...a),
}));
jest.mock("@/lib/invoices/create-from-payload", () => ({
  createInvoiceFromPayload: (...a: unknown[]) => mockCreate(...a),
  updateDraftInvoiceFromPayload: (...a: unknown[]) => mockUpdate(...a),
}));
jest.mock("@/lib/clients/service", () => ({ getClientById: (...a: unknown[]) => mockGetClient(...a) }));
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: (...a: unknown[]) => mockGetInvoice(...a) }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: (...a: unknown[]) => mockGetCompany(...a) }));

import { submitInvoiceForm } from "@/lib/assistant/form-submit";
import { invoiceFormContext } from "@/lib/assistant/forms/invoice-form";
import type { FormCardData, InvoiceFormValues } from "@/lib/assistant/cards";

const scope = { userId: "acc-1", actorId: undefined as string | undefined, conversationId: "conv-1" };
const values: InvoiceFormValues = {
  partner: { mode: "saved", clientId: "c1", name: "Nagy Bendegúz" },
  lineItems: [
    { description: " Könyvelés ", quantity: 2, unit: "óra", unitPrice: 10000, vat: "27" },
    { description: "Ügyintézés", quantity: 1, unit: "", unitPrice: 5000, vat: "AAM" },
  ],
  issueDate: "2026-12-07",
  dueDate: "2026-12-15",
  paymentMethod: "transfer",
  currency: "HUF",
};
const formCard = (over: Partial<FormCardData> = {}): FormCardData => ({
  type: "form", kind: "invoiceDraft", formId: "form-1", mode: "create", documentType: "invoice",
  values, missing: [], options: invoiceFormContext({}), dueDateSource: "account", ...over,
});
const saved = { id: "inv-9", documentType: "invoice", status: "draft", clientName: "Nagy Bendegúz", currency: "HUF", dueDate: "2026-12-15", lineItems: [{ quantity: 2, unitPrice: 10000, vatRate: 27 }] };

function conversationWith(messages: any[]) {
  return { id: "conv-1", title: null, pending: {}, messages: messages.map((m) => ({ createdAt: new Date(), content: "", ...m })) };
}
const withForm = (card = formCard()) => conversationWith([{ role: "assistant", ui: { cards: [card] } }]);

beforeEach(() => {
  jest.resetAllMocks();
  mockGetConversation.mockResolvedValue(withForm());
  mockClaim.mockResolvedValue(true);
  mockGetClient.mockResolvedValue({ id: "c1", name: "Nagy Bendegúz", taxNumber: undefined, zipCode: "2100", city: "Gödöllő", address: "Fő u. 1", country: "HU" });
  mockGetCompany.mockResolvedValue({ vatExempt: false });
  mockCreate.mockResolvedValue(saved);
  mockUpdate.mockResolvedValue({ ok: true, invoice: saved });
  mockGetInvoice.mockResolvedValue({ ...saved });
});

describe("submitInvoiceForm", () => {
  it("creates a DRAFT (status forced), maps VAT codes, and answers with the draft card", async () => {
    const out = await submitInvoiceForm({ ...scope, formId: "form-1", values });
    expect(out).toMatchObject({ ok: true, duplicate: false, notice: "formDraftCreated" });
    if (!out.ok) throw new Error();
    expect(out.cards[0]).toMatchObject({ type: "draft", id: "inv-9" });
    const [userId, body] = mockCreate.mock.calls[0];
    expect(userId).toBe("acc-1");
    expect(body).toMatchObject({ status: "draft", documentType: "invoice", clientName: "Nagy Bendegúz", clientZipCode: "2100", issueDate: "2026-12-07", dueDate: "2026-12-15", currency: "HUF", paymentMethod: "transfer" });
    expect(body.lineItems).toEqual([
      { description: "Könyvelés", quantity: 2, unitPrice: 10000, vatRate: 27, vatCategory: "normal", unit: "óra" },
      { description: "Ügyintézés", quantity: 1, unitPrice: 5000, vatRate: 0, vatCategory: "AAM" },
    ]);
    // Nothing that could number, send or report anything.
    for (const k of ["submitToNav", "sendEmail", "emailTo", "invoiceNumber"]) expect(body).not.toHaveProperty(k);
  });

  it("builds a new private buyer snapshot without a tax number and no partner record", async () => {
    const v: InvoiceFormValues = { ...values, partner: { mode: "new", clientType: "private", name: " Nagy Bendegúz ", taxNumber: "12345678-1-23", zipCode: "2100", city: "Gödöllő", address: "Szent János u. 14", country: "hu" } };
    mockGetConversation.mockResolvedValue(withForm(formCard({ values: v })));
    await submitInvoiceForm({ ...scope, formId: "form-1", values: v });
    expect(mockGetClient).not.toHaveBeenCalled();
    expect(mockCreate.mock.calls[0][1]).toMatchObject({ clientName: "Nagy Bendegúz", clientZipCode: "2100", clientCountry: "HU" });
    expect(mockCreate.mock.calls[0][1].clientTaxNumber).toBeUndefined();
  });

  it("stores the submission and the result, so the model and a reload both see them, and audits it", async () => {
    await submitInvoiceForm({ ...scope, formId: "form-1", values });
    expect(mockClaim).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "conv-1", formId: "form-1", ui: { formSubmit: { formId: "form-1", values } } }));
    expect(mockClaim.mock.calls[0][0].content).toMatch(/^\[form invoiceDraft submitted\]/);
    const [conv, messages, , ui] = mockAppend.mock.calls[0];
    expect(conv).toBe("conv-1");
    expect(messages[0].content).toBe("Draft saved, id=inv-9, NOT issued.");
    expect(ui).toMatchObject({ notice: "formDraftCreated", cards: [{ type: "draft", id: "inv-9" }] });
    expect(mockLog).toHaveBeenCalledWith(expect.objectContaining({ tool: "form:invoiceDraft", level: "draft", userId: "acc-1", outcome: "ok" }));
  });

  it("is idempotent: a second submit of the same formId creates nothing and returns the same draft", async () => {
    mockGetConversation.mockResolvedValue(
      conversationWith([
        { role: "assistant", ui: { cards: [formCard()] } },
        { role: "user", content: "[form invoiceDraft submitted] {}", ui: { formSubmit: { formId: "form-1", values } } },
        { role: "assistant", content: "Draft saved", ui: { notice: "formDraftCreated", cards: [{ type: "draft", id: "inv-9", clientName: "x" }] } },
      ]),
    );
    const out = await submitInvoiceForm({ ...scope, formId: "form-1", values });
    expect(out).toMatchObject({ ok: true, duplicate: true, cards: [{ type: "draft", id: "inv-9" }] });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("a lost race on the claim creates nothing (in progress)", async () => {
    mockClaim.mockResolvedValue(false);
    const out = await submitInvoiceForm({ ...scope, formId: "form-1", values });
    expect(out).toMatchObject({ ok: false, code: "in_progress" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("releases the claim when the draft could not be created, so the user can retry", async () => {
    mockCreate.mockRejectedValue(new Error("boom"));
    await expect(submitInvoiceForm({ ...scope, formId: "form-1", values })).rejects.toThrow("boom");
    expect(mockRelease).toHaveBeenCalledWith("form-1");
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("unknown conversation (foreign or deleted) and unknown formId are 'not found'", async () => {
    mockGetConversation.mockResolvedValue(null);
    expect(await submitInvoiceForm({ ...scope, formId: "form-1", values })).toMatchObject({ ok: false, code: "not_found" });
    mockGetConversation.mockResolvedValue(withForm());
    expect(await submitInvoiceForm({ ...scope, formId: "other", values })).toMatchObject({ ok: false, code: "not_found" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("scopes the conversation lookup to the account and actor", async () => {
    await submitInvoiceForm({ ...scope, actorId: "act-1", formId: "form-1", values });
    expect(mockGetConversation).toHaveBeenCalledWith("conv-1", "acc-1", "act-1");
  });

  it("refuses unknown keys and invalid values with the shared {path, code} list; nothing is created", async () => {
    expect(await submitInvoiceForm({ ...scope, formId: "form-1", values: { ...values, status: "sent" } })).toMatchObject({ ok: false, code: "invalid" });
    const bad = await submitInvoiceForm({ ...scope, formId: "form-1", values: { ...values, dueDate: "2026-12-01", lineItems: [{ ...values.lineItems[0], quantity: 0 }] } });
    expect(bad).toMatchObject({ ok: false, code: "invalid" });
    if (bad.ok || bad.code !== "invalid") throw new Error();
    expect(bad.errors).toEqual([
      { path: "lineItems[0].quantity", code: "mustBePositive" },
      { path: "dueDate", code: "beforeIssue" },
    ]);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it("re-checks that a saved partner belongs to the account", async () => {
    mockGetClient.mockResolvedValue(null);
    const out = await submitInvoiceForm({ ...scope, formId: "form-1", values });
    expect(out).toMatchObject({ ok: false, code: "invalid", errors: [{ path: "partner", code: "notFound" }] });
    expect(mockGetClient).toHaveBeenCalledWith("acc-1", "c1");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("locks a VAT-exempt company to AAM on the server, whatever the client sent", async () => {
    mockGetCompany.mockResolvedValue({ vatExempt: true });
    const out = await submitInvoiceForm({ ...scope, formId: "form-1", values });
    expect(out).toMatchObject({ ok: false, code: "invalid" });
    if (out.ok || out.code !== "invalid") throw new Error();
    expect(out.errors).toEqual([{ path: "lineItems[0].vat", code: "notAllowed" }]);
  });

  describe("update mode", () => {
    const updateForm = () => formCard({ mode: "update", draftId: "inv-9" });
    beforeEach(() => mockGetConversation.mockResolvedValue(withForm(updateForm())));

    it("updates the draft named on the SERVER-stored form, not one the client names", async () => {
      const out = await submitInvoiceForm({ ...scope, formId: "form-1", values });
      expect(out).toMatchObject({ ok: true });
      expect(mockUpdate).toHaveBeenCalledWith("acc-1", "inv-9", expect.objectContaining({ status: "draft" }));
      expect(mockCreate).not.toHaveBeenCalled();
    });

    it("refuses when the draft is gone or no longer a draft", async () => {
      mockGetInvoice.mockResolvedValue({ ...saved, status: "unpaid" });
      expect(await submitInvoiceForm({ ...scope, formId: "form-1", values })).toMatchObject({ ok: false, code: "invalid", errors: [{ path: "draft", code: "notDraft" }] });
      mockGetInvoice.mockResolvedValue(null);
      expect(await submitInvoiceForm({ ...scope, formId: "form-1", values })).toMatchObject({ ok: false, code: "invalid", errors: [{ path: "draft", code: "notDraft" }] });
      expect(mockUpdate).not.toHaveBeenCalled();
    });
  });
});
