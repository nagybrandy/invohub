// The partner form submit: no model call, NOTHING is created (only the confirm card is prepared),
// ownership from the stored card, idempotent on formId.
const mockGetConversation = jest.fn();
const mockClaim = jest.fn();
const mockRelease = jest.fn();
const mockComplete = jest.fn();
const mockAppend = jest.fn();
const mockLog = jest.fn();
const mockExecute = jest.fn();
const mockCreateClient = jest.fn();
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
jest.mock("@/lib/assistant/tools/partner-tool", () => ({
  createPartnerTool: { ...jest.requireActual("@/lib/assistant/tools/partner-tool").createPartnerTool, execute: (...a: unknown[]) => mockExecute(...a) },
}));
jest.mock("@/lib/assistant/pending", () => ({ getPendingAction: (...a: unknown[]) => mockGetPending(...a) }));
jest.mock("@/lib/clients/service", () => ({ getClientById: jest.fn(), createClient: (...a: unknown[]) => mockCreateClient(...a) }));
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: jest.fn() }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn() }));
jest.mock("@/lib/invoices/create-from-payload", () => ({ createInvoiceFromPayload: jest.fn(), updateDraftInvoiceFromPayload: jest.fn() }));

import { submitAssistantForm } from "@/lib/assistant/form-submit";
import type { ConfirmCardData, FormCardData, PartnerFormValues } from "@/lib/assistant/cards";

const scope = { userId: "acc-1", actorId: undefined as string | undefined, role: "entrepreneur", conversationId: "conv-1" };
const values: PartnerFormValues = { clientType: "private", name: "Nagy Péter", zipCode: "1011", city: "Budapest", address: "Fő u. 1", country: "HU", email: "p@x.hu" };
const partnerCard = (): FormCardData => ({ type: "form", kind: "partner", formId: "pf-1", values: { clientType: "private", name: "Nagy Péter", country: "HU" }, missing: ["zipCode"] });
const confirm: ConfirmCardData = { type: "confirm", pendingId: "p1", action: "partner", expiresAt: "2099-12-08T10:00:00.000Z", summary: { fields: [{ field: "name", value: "Nagy Péter" }] } };

const conv = (messages: any[]) => ({ id: "conv-1", title: null, pending: {}, messages: messages.map((m) => ({ createdAt: new Date(), content: "", ...m })) });
const withForm = () => conv([{ role: "assistant", ui: { cards: [partnerCard()] } }]);

beforeEach(() => {
  jest.resetAllMocks();
  mockGetConversation.mockResolvedValue(withForm());
  mockClaim.mockResolvedValue(true);
  mockComplete.mockResolvedValue(undefined);
  mockAppend.mockResolvedValue(undefined);
  mockReopen.mockResolvedValue(undefined);
  mockExecute.mockResolvedValue({ status: "awaiting_confirmation", card: confirm });
});

describe("submitAssistantForm: partner", () => {
  it("prepares the confirm card from the validated values and creates NOTHING", async () => {
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(out).toMatchObject({ ok: true, duplicate: false, notice: "formPartnerReady", cards: [confirm] });
    expect(mockCreateClient).not.toHaveBeenCalled();
    const [input, ctx] = mockExecute.mock.calls[0];
    expect(input).toEqual({ name: "Nagy Péter", partyType: "private_person", zipCode: "1011", city: "Budapest", address: "Fő u. 1", country: "HU", email: "p@x.hu" });
    expect(ctx).toMatchObject({ userId: "acc-1", conversationId: "conv-1", role: "entrepreneur" });
  });

  it("claims before preparing and stores the result message with the formId", async () => {
    await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(mockClaim).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "conv-1", formId: "pf-1", ui: { formSubmit: { formId: "pf-1", values } } }));
    expect(mockClaim.mock.invocationCallOrder[0]).toBeLessThan(mockExecute.mock.invocationCallOrder[0]);
    expect(mockAppend).toHaveBeenCalledWith("conv-1", [expect.objectContaining({ role: "assistant" })], undefined, { formId: "pf-1", cards: [confirm], notice: "formPartnerReady" });
    expect(mockLog).toHaveBeenCalledWith(expect.objectContaining({ tool: "form:partner", outcome: "ok" }));
  });

  it("a company maps to company with its tax number; a foreign company keeps only its EU VAT number", async () => {
    await submitAssistantForm({ ...scope, formId: "pf-1", values: { clientType: "company", name: "Új Kft.", taxNumber: "12345678-1-42", country: "HU", address: "ignored" } });
    expect(mockExecute.mock.calls[0][0]).toMatchObject({ partyType: "company", taxNumber: "12345678-1-42" });
    mockGetConversation.mockResolvedValue(withForm());
    await submitAssistantForm({ ...scope, formId: "pf-1", values: { clientType: "company", name: "Acme GmbH", taxNumber: "12345678-1-42", euVatNumber: "de 123456789", country: "DE" } });
    const input = mockExecute.mock.calls[1][0];
    expect(input).toMatchObject({ partyType: "company", euVatNumber: "DE123456789", country: "DE" });
    expect(input.taxNumber).toBeUndefined();
  });

  it("a private person never carries tax data", async () => {
    await submitAssistantForm({ ...scope, formId: "pf-1", values: { ...values, taxNumber: "12345678-1-42", euVatNumber: "DE123456789" } });
    const input = mockExecute.mock.calls[0][0];
    expect(input.taxNumber).toBeUndefined();
    expect(input.euVatNumber).toBeUndefined();
  });

  it("invalid values return the shared {path, code} list; no claim, nothing prepared", async () => {
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values: { clientType: "private", name: "Nagy Péter" } });
    expect(out).toEqual({ ok: false, code: "invalid", errors: [{ path: "zipCode", code: "required" }, { path: "city", code: "required" }, { path: "address", code: "required" }] });
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("refuses unknown keys", async () => {
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values: { ...values, userId: "other" } });
    expect(out).toEqual({ ok: false, code: "invalid", errors: [{ path: "", code: "invalid" }] });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("an existing partner is reported by name, with no confirm card", async () => {
    mockExecute.mockResolvedValue({ status: "already_exists", partner: { id: "c9", name: "Nagy Péter" } });
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(out).toMatchObject({ ok: true, notice: "formPartnerExists", noticeName: "Nagy Péter", cards: [] });
    expect(mockAppend).toHaveBeenCalledWith("conv-1", expect.anything(), undefined, { formId: "pf-1", cards: [], notice: "formPartnerExists", noticeName: "Nagy Péter" });
  });

  it("a role that may not manage partners is refused and the claim is released", async () => {
    mockExecute.mockResolvedValue({ status: "not_allowed" });
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(out).toEqual({ ok: false, code: "invalid", errors: [{ path: "", code: "forbidden" }] });
    expect(mockRelease).toHaveBeenCalledWith("pf-1");
  });

  it("a failing preparation releases the claim so the user can retry", async () => {
    mockExecute.mockRejectedValue(new Error("db down"));
    await expect(submitAssistantForm({ ...scope, formId: "pf-1", values })).rejects.toThrow("db down");
    expect(mockRelease).toHaveBeenCalledWith("pf-1");
  });

  it("replay: the earlier result is returned, nothing is prepared again", async () => {
    mockGetConversation.mockResolvedValue(
      conv([
        { role: "assistant", ui: { cards: [partnerCard()] } },
        { role: "user", ui: { formSubmit: { formId: "pf-1", values } } },
        { role: "assistant", ui: { formId: "pf-1", cards: [confirm], notice: "formPartnerReady" } },
      ]),
    );
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(out).toMatchObject({ ok: true, duplicate: true, notice: "formPartnerReady", cards: [confirm] });
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it("a lost claim race is 'in progress'", async () => {
    mockClaim.mockResolvedValue(false);
    expect(await submitAssistantForm({ ...scope, formId: "pf-1", values })).toEqual({ ok: false, code: "in_progress" });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("a fresh unfinished claim is 'in progress'; a stale one is re-claimed", async () => {
    const claim = (createdAt: Date) => conv([{ role: "assistant", ui: { cards: [partnerCard()] } }, { role: "user", createdAt, ui: { formSubmit: { formId: "pf-1", values } } }]);
    mockGetConversation.mockResolvedValue(claim(new Date()));
    expect(await submitAssistantForm({ ...scope, formId: "pf-1", values })).toEqual({ ok: false, code: "in_progress" });
    mockGetConversation.mockResolvedValue(claim(new Date(Date.now() - 5 * 60 * 1000)));
    expect(await submitAssistantForm({ ...scope, formId: "pf-1", values })).toMatchObject({ ok: true, notice: "formPartnerReady" });
  });

  it("a forged formId, a foreign conversation, or a form of the other kind is 'not found'", async () => {
    expect(await submitAssistantForm({ ...scope, formId: "forged", values })).toEqual({ ok: false, code: "not_found" });
    mockGetConversation.mockResolvedValue(null);
    expect(await submitAssistantForm({ ...scope, formId: "pf-1", values })).toEqual({ ok: false, code: "not_found" });
    // An invoice values body posted against the partner form is a shape error, not a draft.
    mockGetConversation.mockResolvedValue(withForm());
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values: { partner: { mode: "empty" }, lineItems: [] } });
    expect(out).toMatchObject({ ok: false, code: "invalid" });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("scopes the conversation lookup to the account and actor", async () => {
    await submitAssistantForm({ ...scope, actorId: "act-1", formId: "pf-1", values });
    expect(mockGetConversation).toHaveBeenCalledWith("conv-1", "acc-1", "act-1");
  });

  it("the result message failing after the confirm card exists does not fail the submit", async () => {
    mockAppend.mockRejectedValue(new Error("x"));
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await submitAssistantForm({ ...scope, formId: "pf-1", values })).toMatchObject({ ok: true, notice: "formPartnerReady" });
  });

  it("records the outcome on the claim BEFORE the result message, under resultRef (pending id or 'exists')", async () => {
    await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(mockComplete).toHaveBeenCalledWith("pf-1", "p1", "resultRef");
    expect(mockComplete.mock.invocationCallOrder[0]).toBeLessThan(mockAppend.mock.invocationCallOrder[0]);
    mockComplete.mockClear();
    mockGetConversation.mockResolvedValue(withForm());
    mockExecute.mockResolvedValue({ status: "already_exists", partner: { id: "c9", name: "Nagy Péter" } });
    await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(mockComplete).toHaveBeenCalledWith("pf-1", "exists", "resultRef");
  });

  describe("completed claim without a result message (append failed)", () => {
    const completed = (resultRef: string, createdAt = new Date()) =>
      conv([{ role: "assistant", ui: { cards: [partnerCard()] } }, { role: "user", createdAt, ui: { formSubmit: { formId: "pf-1", values, resultRef } } }]);
    const pendingRow = (over: Record<string, unknown> = {}) => ({
      id: "p1",
      status: "pending",
      expiresAt: new Date(Date.now() + 5 * 60_000),
      input: { name: "Nagy Péter", partyType: "private_person", zipCode: "1011", city: "Budapest", address: "Fő u. 1", country: "HU" },
      ...over,
    });

    it("rebuilds the confirm card from the stored pending action; no second pending action", async () => {
      mockGetConversation.mockResolvedValue(completed("p1"));
      mockGetPending.mockResolvedValue(pendingRow());
      const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
      expect(mockGetPending).toHaveBeenCalledWith("p1", "acc-1");
      expect(out).toMatchObject({ ok: true, duplicate: true, notice: "formPartnerReady" });
      const card = (out as { cards: ConfirmCardData[] }).cards[0];
      expect(card).toMatchObject({ type: "confirm", pendingId: "p1", action: "partner" });
      expect(card.summary.fields).toEqual(expect.arrayContaining([{ field: "name", value: "Nagy Péter" }]));
      expect(mockExecute).not.toHaveBeenCalled();
      expect(mockClaim).not.toHaveBeenCalled();
    });

    it("a fresh completed claim is not 'in progress'", async () => {
      mockGetConversation.mockResolvedValue(completed("p1", new Date()));
      mockGetPending.mockResolvedValue(pendingRow());
      expect(await submitAssistantForm({ ...scope, formId: "pf-1", values })).toMatchObject({ ok: true, duplicate: true });
    });

    it("the 'exists' marker answers with the stored name and creates nothing", async () => {
      mockGetConversation.mockResolvedValue(completed("exists"));
      const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
      expect(out).toMatchObject({ ok: true, duplicate: true, notice: "formPartnerExists", noticeName: "Nagy Péter", cards: [] });
      expect(mockExecute).not.toHaveBeenCalled();
    });

    it("a pending action that cannot be found: the earlier outcome without a card, nothing created", async () => {
      mockGetConversation.mockResolvedValue(completed("p1"));
      mockGetPending.mockResolvedValue(null);
      const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
      expect(out).toMatchObject({ ok: true, duplicate: true, notice: "formPartnerReady", cards: [] });
      expect(mockExecute).not.toHaveBeenCalled();
    });

    it("an EXPIRED pending action is prepared again (claim reopened, new pending)", async () => {
      mockGetConversation.mockResolvedValue(completed("p1"));
      mockGetPending.mockResolvedValue(pendingRow({ status: "expired" }));
      const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
      expect(mockReopen).toHaveBeenCalledWith("pf-1", "p1");
      expect(mockClaim).toHaveBeenCalled();
      expect(mockExecute).toHaveBeenCalledTimes(1);
      expect(out).toMatchObject({ ok: true, duplicate: false, cards: [confirm] });
    });
  });

  it("a result message whose confirm card has expired is prepared again", async () => {
    const old = { ...confirm, pendingId: "old", expiresAt: new Date(Date.now() - 60_000).toISOString() };
    mockGetConversation.mockResolvedValue(
      conv([
        { role: "assistant", ui: { cards: [partnerCard()] } },
        { role: "user", ui: { formSubmit: { formId: "pf-1", values, resultRef: "old" } } },
        { role: "assistant", ui: { formId: "pf-1", cards: [old], notice: "formPartnerReady" } },
      ]),
    );
    mockGetPending.mockResolvedValue({ id: "old", status: "expired", expiresAt: new Date(Date.now() - 60_000), input: {} });
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
    expect(mockReopen).toHaveBeenCalledWith("pf-1", "old");
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ ok: true, duplicate: false, cards: [confirm] });
  });

  it.each(["confirmed", "executing", "cancelled", "continued"])(
    "an expired-looking card whose pending action is %s is NOT prepared again (no second save)",
    async (status) => {
      const old = { ...confirm, pendingId: "old", expiresAt: new Date(Date.now() - 60_000).toISOString() };
      mockGetConversation.mockResolvedValue(
        conv([
          { role: "assistant", ui: { cards: [partnerCard()] } },
          { role: "user", ui: { formSubmit: { formId: "pf-1", values, resultRef: "old" } } },
          { role: "assistant", ui: { formId: "pf-1", cards: [old], notice: "formPartnerReady" } },
        ]),
      );
      mockGetPending.mockResolvedValue({ id: "old", status, expiresAt: new Date(Date.now() - 60_000), input: {} });
      const out = await submitAssistantForm({ ...scope, formId: "pf-1", values });
      expect(mockReopen).not.toHaveBeenCalled();
      expect(mockExecute).not.toHaveBeenCalled();
      expect(out).toMatchObject({ ok: true, duplicate: true, cards: [old] });
    },
  );

  it("an unexpired result message is still returned as is", async () => {
    const live = { ...confirm, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    mockGetConversation.mockResolvedValue(
      conv([
        { role: "assistant", ui: { cards: [partnerCard()] } },
        { role: "assistant", ui: { formId: "pf-1", cards: [live], notice: "formPartnerReady" } },
      ]),
    );
    expect(await submitAssistantForm({ ...scope, formId: "pf-1", values })).toMatchObject({ duplicate: true, cards: [live] });
    expect(mockReopen).not.toHaveBeenCalled();
  });

  it("a country that is not two letters is a field error, not a path-less dead end", async () => {
    const out = await submitAssistantForm({ ...scope, formId: "pf-1", values: { ...values, country: "H" } });
    expect(out).toMatchObject({ ok: false, code: "invalid" });
    expect(mockExecute).not.toHaveBeenCalled();
  });
});
