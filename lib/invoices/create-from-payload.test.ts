// lib/invoices/create-from-payload.test.ts
jest.mock("@/lib/invoices/service", () => {
  // A minimal stand-in for the real CompanyProfileIncompleteError — same
  // shape (name/missingFields), so `instanceof` checks in
  // create-from-payload.ts work against errors constructed with THIS
  // class from the test file (both resolve the same mocked module).
  class CompanyProfileIncompleteError extends Error {
    missingFields: string[];
    constructor(missingFields: string[]) {
      super("Company profile is incomplete.");
      this.name = "CompanyProfileIncompleteError";
      this.missingFields = missingFields;
    }
  }
  return {
    listInvoices: jest.fn(),
    upsertInvoice: jest.fn(),
    getInvoiceById: jest.fn(),
    CompanyProfileIncompleteError,
  };
});

jest.mock("@/lib/companies/service", () => ({
  getCompanyByUserId: jest.fn().mockResolvedValue(null),
}));

jest.mock("@/lib/invoices/exchange-rate-autofill", () => ({
  autofillMissingExchangeRate: jest.fn(),
}));

import { PlanLimitReachedError } from "@/lib/billing/errors";
import {
  BuyerAddressMissingError,
  createInvoiceFromPayload,
  updateDraftInvoiceFromPayload,
  validateExternalInvoiceInput,
  type ExternalInvoiceInput,
} from "@/lib/invoices/create-from-payload";
import { LegacyVatCategoryError } from "@/lib/invoices/errors";
import { CompanyProfileIncompleteError, getInvoiceById, upsertInvoice } from "@/lib/invoices/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { autofillMissingExchangeRate } from "@/lib/invoices/exchange-rate-autofill";
import { InvoiceAlreadyFinalizedError } from "@/lib/invoices/errors";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const mockUpsertInvoice = upsertInvoice as jest.MockedFunction<typeof upsertInvoice>;
const mockGetInvoiceById = getInvoiceById as jest.MockedFunction<typeof getInvoiceById>;
const mockGetCompanyByUserId = getCompanyByUserId as jest.MockedFunction<
  typeof getCompanyByUserId
>;
const mockAutofill = autofillMissingExchangeRate as jest.MockedFunction<
  typeof autofillMissingExchangeRate
>;

describe("validateExternalInvoiceInput", () => {
  const valid: ExternalInvoiceInput = {
    clientName: "Client Kft.",
    lineItems: [{ description: "Consulting", quantity: 1, unitPrice: 10000, vatRate: 27 }],
  };

  it("accepts valid payload", () => {
    expect(validateExternalInvoiceInput(valid)).toBeNull();
  });

  it("rejects non-finite quantity and unitPrice so Infinity can never be stored", () => {
    for (const bad of [Infinity, -Infinity, NaN]) {
      expect(validateExternalInvoiceInput({ ...valid, lineItems: [{ ...valid.lineItems[0], quantity: bad }] })).toMatch(/quantity/);
      expect(validateExternalInvoiceInput({ ...valid, lineItems: [{ ...valid.lineItems[0], unitPrice: bad }] })).toMatch(/unitPrice/);
    }
  });

  it("requires clientName", () => {
    expect(validateExternalInvoiceInput({ ...valid, clientName: "" })).toContain(
      "clientName"
    );
  });

  it("requires lineItems", () => {
    expect(validateExternalInvoiceInput({ clientName: "X", lineItems: [] })).toContain(
      "lineItems"
    );
  });

  it("validates vatRate", () => {
    expect(
      validateExternalInvoiceInput({
        ...valid,
        lineItems: [{ description: "X", quantity: 1, unitPrice: 1, vatRate: 99 as 27 }],
      })
    ).toContain("vatRate");
  });

  it("validates emailTo format", () => {
    expect(
      validateExternalInvoiceInput({
        ...valid,
        emailTo: ["billing@acme.hu", "not-an-email"],
      })
    ).toContain("emailTo");
  });

  it("accepts emailTo as array", () => {
    expect(
      validateExternalInvoiceInput({
        ...valid,
        emailTo: ["billing@acme.hu", "accounting@acme.hu"],
      })
    ).toBeNull();
  });

  it("validates vatCategory", () => {
    expect(
      validateExternalInvoiceInput({
        ...valid,
        lineItems: [{ description: "X", quantity: 1, unitPrice: 1, vatCategory: "BOGUS" as never }],
      })
    ).toContain("vatCategory");
  });

  it("no longer requires exchangeRate for a non-HUF currency — the server auto-fetches the MNB rate", () => {
    expect(validateExternalInvoiceInput({ ...valid, currency: "EUR" })).toBeNull();
  });

  it("accepts a non-HUF currency with a positive exchangeRate (AC11)", () => {
    expect(
      validateExternalInvoiceInput({ ...valid, currency: "EUR", exchangeRate: 390.5 })
    ).toBeNull();
  });

  it("rejects a non-positive exchangeRate (AC11)", () => {
    expect(
      validateExternalInvoiceInput({ ...valid, currency: "EUR", exchangeRate: -1 })
    ).toContain("exchangeRate");
  });

  it("rejects a non-numeric exchangeRate (AC11)", () => {
    expect(
      validateExternalInvoiceInput({ ...valid, currency: "EUR", exchangeRate: "390" as never })
    ).toContain("exchangeRate");
  });

  it("does not require exchangeRate for HUF", () => {
    expect(validateExternalInvoiceInput({ ...valid, currency: "HUF" })).toBeNull();
  });

  it("rejects an unknown paymentMethod, naming the field and the four valid values", () => {
    const error = validateExternalInvoiceInput({
      ...valid,
      paymentMethod: "bitcoin" as never,
    });
    expect(error).not.toBeNull();
    expect(error).toContain("paymentMethod");
    expect(error).toContain("transfer");
    expect(error).toContain("cash");
    expect(error).toContain("card");
    expect(error).toContain("other");
  });

  it("accepts a known paymentMethod", () => {
    expect(
      validateExternalInvoiceInput({ ...valid, paymentMethod: "cash" })
    ).toBeNull();
  });

  it("accepts a payload with no paymentMethod at all", () => {
    expect(validateExternalInvoiceInput(valid)).toBeNull();
  });

  it("accepts a valid YYYY-MM-DD fulfillmentDate", () => {
    expect(
      validateExternalInvoiceInput({ ...valid, fulfillmentDate: "2026-09-12" })
    ).toBeNull();
  });

  it("accepts a parseable ISO datetime fulfillmentDate (sliced later)", () => {
    expect(
      validateExternalInvoiceInput({
        ...valid,
        fulfillmentDate: "2026-09-12T10:00:00.000Z",
      })
    ).toBeNull();
  });

  it("rejects a non-YYYY-MM-DD fulfillmentDate, naming the field", () => {
    const error = validateExternalInvoiceInput({
      ...valid,
      fulfillmentDate: "not-a-date",
    });
    expect(error).not.toBeNull();
    expect(error).toContain("fulfillmentDate");
  });

  it("accepts a payload with no fulfillmentDate at all", () => {
    expect(validateExternalInvoiceInput(valid)).toBeNull();
  });
});

describe("createInvoiceFromPayload", () => {
  const input: ExternalInvoiceInput = {
    clientName: "Client Kft.",
    lineItems: [{ description: "Consulting", quantity: 1, unitPrice: 10000 }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCompanyByUserId.mockResolvedValue(null);
    mockUpsertInvoice.mockImplementation((_uid, inv) => Promise.resolve(inv));
    // Mirrors the real fallback logic (network fetch itself is covered by
    // exchange-rate-autofill.test.ts) so existing HUF-default fixtures here
    // never accidentally depend on a real MNB call.
    mockAutofill.mockImplementation(async ({ exchangeRate }) =>
      typeof exchangeRate === "number" && Number.isFinite(exchangeRate) && exchangeRate > 0
        ? exchangeRate
        : undefined
    );
  });

  it("uses a caller-planned id when given (idempotent retries upsert the same row)", async () => {
    const saved = await createInvoiceFromPayload("user-1", input, { id: "planned-1" });
    expect(saved.id).toBe("planned-1");
    expect(mockUpsertInvoice.mock.calls[0][1].id).toBe("planned-1");
  });

  it("leaves invoiceNumber blank so it's assigned at finalize", async () => {
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.invoiceNumber).toBe("");
    expect(saved.documentType).toBe("invoice");
  });

  it("defaults every line to normal 27% VAT for a non-exempt company", async () => {
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.lineItems[0].vatCategory).toBe("normal");
    expect(saved.lineItems[0].vatRate).toBe(27);
  });

  it("defaults every line to AAM/0% for a VAT-exempt company", async () => {
    mockGetCompanyByUserId.mockResolvedValue({
      id: "co-1",
      userId: "user-1",
      name: "Solo EV",
      country: "HU",
      vatExempt: true,
    } as never);
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.lineItems[0].vatCategory).toBe("AAM");
    expect(saved.lineItems[0].vatRate).toBe(0);
  });

  it("respects an explicit vatCategory even for a non-exempt company", async () => {
    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      lineItems: [{ description: "Export", quantity: 1, unitPrice: 100, vatCategory: "FAD" }],
    });
    expect(saved.lineItems[0].vatCategory).toBe("FAD");
    expect(saved.lineItems[0].vatRate).toBe(0);
  });

  it("defaults currency to HUF for an HU company", async () => {
    mockGetCompanyByUserId.mockResolvedValue({
      id: "co-1",
      userId: "user-1",
      name: "Solo EV",
      country: "HU",
    } as never);
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.currency).toBe("HUF");
  });

  it("defaults currency to HUF when there is no company yet (onboarding)", async () => {
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.currency).toBe("HUF");
  });

  it("carries a valid fulfillmentDate through to the built Invoice (AC10)", async () => {
    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      fulfillmentDate: "2026-09-12",
    });
    expect(saved.fulfillmentDate).toBe("2026-09-12");
  });

  it("slices a parseable ISO datetime fulfillmentDate to its date part (AC10)", async () => {
    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      fulfillmentDate: "2026-09-12T10:00:00.000Z",
    });
    expect(saved.fulfillmentDate).toBe("2026-09-12");
  });

  it("leaves fulfillmentDate undefined when omitted (AC10)", async () => {
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.fulfillmentDate).toBeUndefined();
  });

  it("throws naming fulfillmentDate for an invalid value instead of persisting it raw (AC10)", async () => {
    await expect(
      createInvoiceFromPayload("user-1", { ...input, fulfillmentDate: "not-a-date" })
    ).rejects.toThrow(/fulfillmentDate/);
    expect(mockUpsertInvoice).not.toHaveBeenCalled();
  });

  it("sets exchangeRate on the created invoice for a non-HUF payload (AC11)", async () => {
    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      currency: "EUR",
      exchangeRate: 390.5,
    });
    expect(saved.currency).toBe("EUR");
    expect(saved.exchangeRate).toBe(390.5);
  });

  it("auto-fills the MNB rate when a non-HUF payload omits exchangeRate (safety net)", async () => {
    mockAutofill.mockResolvedValue(397.5);

    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      currency: "EUR",
      issueDate: "2026-09-22",
    });

    expect(saved.exchangeRate).toBe(397.5);
    expect(mockAutofill).toHaveBeenCalledWith({
      currency: "EUR",
      exchangeRate: undefined,
      issueDate: "2026-09-22",
    });
  });

  it("passes the persisted fulfillment date to the MNB autofill (Áfa tv. 80. §)", async () => {
    mockAutofill.mockResolvedValue(398.1);

    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      currency: "EUR",
      issueDate: "2026-09-22",
      fulfillmentDate: "2026-09-15",
    });

    expect(saved.fulfillmentDate).toBe("2026-09-15");
    expect(mockAutofill).toHaveBeenCalledWith(
      expect.objectContaining({ issueDate: "2026-09-22", fulfillmentDate: "2026-09-15" })
    );
  });

  it("never calls the MNB autofill helper for a HUF invoice", async () => {
    await createInvoiceFromPayload("user-1", input);
    expect(mockAutofill).not.toHaveBeenCalled();
  });

  it("rejects a non-HUF payload with an invalid exchangeRate before ever calling upsertInvoice", async () => {
    await expect(
      createInvoiceFromPayload("user-1", { ...input, currency: "EUR", exchangeRate: -1 })
    ).rejects.toThrow(/exchangeRate/);
    expect(mockUpsertInvoice).not.toHaveBeenCalled();
  });

  it("sets paymentMethod from the payload", async () => {
    const saved = await createInvoiceFromPayload("user-1", { ...input, paymentMethod: "cash" });
    expect(saved.paymentMethod).toBe("cash");
  });

  it("leaves paymentMethod undefined when omitted — no silent transfer default", async () => {
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.paymentMethod).toBeUndefined();
  });

  it("passes the buyer address snapshot and line-item unit through", async () => {
    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
      clientCountry: "Magyarország",
      clientEuVatNumber: "HU12345678",
      lineItems: [{ description: "Consulting", quantity: 1, unitPrice: 10000, unit: "óra" }],
    });
    expect(saved.clientZipCode).toBe("1011");
    expect(saved.clientCity).toBe("Budapest");
    expect(saved.clientAddress).toBe("Fő utca 1.");
    expect(saved.clientCountry).toBe("Magyarország");
    expect(saved.clientEuVatNumber).toBe("HU12345678");
    expect(saved.lineItems[0].unit).toBe("óra");
  });

  it("allows a draft (default status) with no buyer address at all", async () => {
    const saved = await createInvoiceFromPayload("user-1", input);
    expect(saved.status).toBe("draft");
    expect(saved.clientAddress).toBeUndefined();
  });

  it("throws BuyerAddressMissingError when creating already-finalized without a complete address (Áfa tv. 169. § e)", async () => {
    await expect(
      createInvoiceFromPayload("user-1", { ...input, status: "sent" })
    ).rejects.toBeInstanceOf(BuyerAddressMissingError);
    expect(mockUpsertInvoice).not.toHaveBeenCalled();
  });

  it("never requires a buyer address for a proforma (díjbekérő) — not an accounting document", async () => {
    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      documentType: "proforma",
      status: "proforma",
    });
    expect(saved.status).toBe("proforma");
    expect(mockUpsertInvoice).toHaveBeenCalledTimes(1);
  });

  it("succeeds creating already-finalized once the buyer address is complete", async () => {
    const saved = await createInvoiceFromPayload("user-1", {
      ...input,
      status: "sent",
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
    });
    expect(saved.status).toBe("sent");
    expect(mockUpsertInvoice).toHaveBeenCalledTimes(1);
  });
});

describe("updateDraftInvoiceFromPayload", () => {
  const validBody: Partial<ExternalInvoiceInput> = {
    clientName: "Updated Kft.",
    lineItems: [{ description: "New line", quantity: 2, unitPrice: 5000 }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCompanyByUserId.mockResolvedValue(null);
    mockUpsertInvoice.mockImplementation((_uid, inv) => Promise.resolve(inv));
  });

  it("returns not_found when the invoice doesn't exist (or belongs to another user)", async () => {
    mockGetInvoiceById.mockResolvedValue(null);
    const result = await updateDraftInvoiceFromPayload("user-1", "missing", validBody);
    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(mockUpsertInvoice).not.toHaveBeenCalled();
  });

  it("returns not_draft for a finalized invoice, without ever calling upsertInvoice", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "sent" }));
    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", validBody);
    expect(result).toEqual({ ok: false, reason: "not_draft" });
    expect(mockUpsertInvoice).not.toHaveBeenCalled();
  });

  it("returns a validation error using the same rules as create, without calling upsertInvoice", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "draft" }));
    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      clientName: "",
      lineItems: [],
    });
    expect(result).toMatchObject({ ok: false, reason: "validation" });
    expect(mockUpsertInvoice).not.toHaveBeenCalled();
  });

  it("updates a draft's fields and persists via upsertInvoice", async () => {
    mockGetInvoiceById.mockResolvedValue(
      makeInvoice({ id: "inv-1", status: "draft", clientName: "Old Kft." })
    );
    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", validBody);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.invoice.clientName).toBe("Updated Kft.");
    expect(result.invoice.lineItems[0].description).toBe("New line");
    expect(mockUpsertInvoice).toHaveBeenCalledTimes(1);
  });

  it("surfaces plan_limit_reached instead of throwing when finalizing the draft exceeds the plan", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "draft", clientName: "Old Kft." }));
    mockUpsertInvoice.mockRejectedValue(new PlanLimitReachedError(15));

    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      ...validBody,
      status: "sent",
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
    });

    expect(result).toEqual({ ok: false, reason: "plan_limit_reached", limit: 15 });
  });

  it("surfaces legacy_vat_category instead of throwing when a line still carries AHK", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "draft" }));
    mockUpsertInvoice.mockRejectedValueOnce(new LegacyVatCategoryError());

    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      ...validBody,
      status: "sent",
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
    });

    expect(result).toEqual({ ok: false, reason: "legacy_vat_category" });
  });

  it("surfaces company_profile_incomplete instead of throwing when upsertInvoice refuses to number the draft", async () => {
    mockGetInvoiceById.mockResolvedValue(
      makeInvoice({ id: "inv-1", status: "draft", clientName: "Old Kft." })
    );
    mockUpsertInvoice.mockRejectedValue(
      new CompanyProfileIncompleteError(["taxNumber", "address"])
    );

    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      ...validBody,
      status: "sent",
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
    });

    expect(result).toEqual({
      ok: false,
      reason: "company_profile_incomplete",
      missingFields: ["taxNumber", "address"],
    });
  });

  it("maps a lost finalize race (InvoiceAlreadyFinalizedError) to not_draft", async () => {
    mockGetInvoiceById.mockResolvedValue(
      makeInvoice({ id: "inv-1", status: "draft", invoiceNumber: "", clientName: "Old Kft." })
    );
    mockUpsertInvoice.mockRejectedValue(new InvoiceAlreadyFinalizedError("INV-2026-00001"));

    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      ...validBody,
      status: "sent",
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
    });

    expect(result).toEqual({ ok: false, reason: "not_draft" });
  });

  it("carries the buyer address snapshot and line-item unit through an update", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "draft" }));
    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      ...validBody,
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
      lineItems: [{ description: "New line", quantity: 2, unitPrice: 5000, unit: "db" }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.invoice.clientZipCode).toBe("1011");
    expect(result.invoice.clientCity).toBe("Budapest");
    expect(result.invoice.clientAddress).toBe("Fő utca 1.");
    expect(result.invoice.lineItems[0].unit).toBe("db");
  });

  it("returns buyer_address_missing when finalizing via update without a complete address", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "draft" }));
    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      ...validBody,
      status: "unpaid",
    });
    expect(result).toEqual({ ok: false, reason: "buyer_address_missing" });
    expect(mockUpsertInvoice).not.toHaveBeenCalled();
  });

  it("finalizes via update once the buyer address is complete", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "draft" }));
    const result = await updateDraftInvoiceFromPayload("user-1", "inv-1", {
      ...validBody,
      status: "unpaid",
      clientZipCode: "1011",
      clientCity: "Budapest",
      clientAddress: "Fő utca 1.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.invoice.status).toBe("unpaid");
  });
});

describe("buyer link and explicit buyer fields (assistant form path)", () => {
  const lines = [{ description: "x", quantity: 1, unitPrice: 1 }];
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCompanyByUserId.mockResolvedValue(null);
    mockUpsertInvoice.mockImplementation((_uid, inv) => Promise.resolve(inv));
  });

  it("create stores the saved partner's id as clientId, and none when omitted", async () => {
    expect((await createInvoiceFromPayload("u", { clientName: "A", clientId: "c1", lineItems: lines })).clientId).toBe("c1");
    expect((await createInvoiceFromPayload("u", { clientName: "A", lineItems: lines })).clientId).toBeUndefined();
  });

  it("update: clientId undefined keeps the link, null clears it, a string re-links", async () => {
    mockGetInvoiceById.mockResolvedValue(makeInvoice({ id: "inv-1", status: "draft", clientId: "old" }));
    const run = (clientId?: string | null) => updateDraftInvoiceFromPayload("u", "inv-1", { clientName: "A", clientId, lineItems: lines });
    expect(((await run(undefined)) as any).invoice.clientId).toBe("old");
    expect(((await run(null)) as any).invoice.clientId).toBeUndefined();
    expect(((await run("new")) as any).invoice.clientId).toBe("new");
  });

  it("update: an explicit empty buyer field overwrites the old value instead of keeping it", async () => {
    mockGetInvoiceById.mockResolvedValue(
      makeInvoice({ id: "inv-1", status: "draft", clientTaxNumber: "12345678-2-41", clientEuVatNumber: "DE123456789", clientZipCode: "1011" }),
    );
    const out = (await updateDraftInvoiceFromPayload("u", "inv-1", {
      clientName: "A", clientTaxNumber: "", clientEuVatNumber: "", clientZipCode: "", lineItems: lines,
    })) as any;
    expect(out.invoice.clientTaxNumber).toBeFalsy();
    expect(out.invoice.clientEuVatNumber).toBeFalsy();
    expect(out.invoice.clientZipCode).toBeFalsy();
  });
});
