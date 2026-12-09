import {
  composerRegions,
  regionForFocusField,
  type ComposerRegionsInput,
} from "@/components/invoices/composer/composer-regions";
import {
  validateBuyerAddressStep,
  validateDueDate,
  validateExchangeRateInput,
  validateLineItemsStep,
  validatePartnerStep,
} from "@/components/invoices/composer/composer-logic";
import { addDaysIso } from "@/components/invoices/composer/useInvoiceComposer";
import type { InvoiceLineItem } from "@/lib/invoices/types";

const TODAY = "2026-12-05";

function line(over: Partial<InvoiceLineItem> = {}): InvoiceLineItem {
  return {
    id: "l1",
    description: "",
    quantity: 1,
    unitPrice: 0,
    vatRate: 27,
    vatCategory: "normal",
    ...over,
  } as InvoiceLineItem;
}

function input(over: Partial<ComposerRegionsInput> = {}): ComposerRegionsInput {
  return {
    mode: "create",
    documentType: "invoice",
    today: TODAY,
    attempted: false,
    issueDate: TODAY,
    fulfillmentDate: TODAY,
    dueDate: addDaysIso(TODAY, 8),
    paymentMethod: "transfer",
    currency: "HUF",
    language: "hu",
    exchangeRate: "",
    clientName: "",
    clientZip: "",
    clientCity: "",
    clientAddress: "",
    clientEmail: "",
    emailOnSend: false,
    lineItems: [line()],
    notes: "",
    company: null,
    companyProfileIncomplete: false,
    ...over,
  };
}

const filledBuyer = { clientName: "Acme", clientZip: "1011", clientCity: "Budapest", clientAddress: "Fő u. 1." };

describe("composerRegions", () => {
  it("an empty new invoice misses the buyer and the first line, defaults the rest", () => {
    const r = composerRegions(input());
    expect(r.regions.buyer.status).toBe("missing");
    expect(r.regions["line:l1"].status).toBe("missing");
    expect(r.regions.issueDate.status).toBe("default");
    expect(r.regions.dueDate.status).toBe("default");
    expect(r.regions.paymentMethod.status).toBe("default");
    expect(r.regions.currency.status).toBe("default");
    expect(r.regions.exchangeRate).toBeUndefined();
    expect(r.missingForIssue).toEqual(["buyer", "line:l1"]);
    expect(r.missingForDraft).toEqual(["buyer", "line:l1"]);
  });

  it("a recurring draft without a fulfilment date blocks issue, not draft", () => {
    const r = composerRegions(
      input({ clientName: "Acme", lineItems: [line({ description: "Munka" })], ...filledBuyer, fulfillmentDate: "", fulfillmentRequired: true })
    );
    expect(r.regions.fulfillmentDate.status).toBe("missing");
    expect(r.missingForIssue).toContain("fulfillmentDate");
    expect(r.missingForDraft).not.toContain("fulfillmentDate");
  });

  it("an ordinary invoice never blocks on the fulfilment date", () => {
    const r = composerRegions(input({ fulfillmentDate: "" }));
    expect(r.missingForIssue).not.toContain("fulfillmentDate");
  });

  it("a buyer name without address is missing for issue but not for draft", () => {
    const r = composerRegions(input({ clientName: "Acme", lineItems: [line({ description: "Munka" })] }));
    expect(r.regions.buyer.status).toBe("missing");
    expect(r.regions.buyer.messageKey).toBe("invoices.errors.buyerAddressRequired");
    expect(r.missingForIssue).toEqual(["buyer"]);
    expect(r.missingForDraft).toEqual([]);
  });

  it("a proforma does not need the buyer address", () => {
    const r = composerRegions(
      input({ documentType: "proforma", clientName: "Acme", lineItems: [line({ description: "x" })] })
    );
    expect(r.missingForIssue).toEqual([]);
  });

  it("the buyer clears once the name and address are filled", () => {
    const r = composerRegions(input({ ...filledBuyer, lineItems: [line({ description: "x" })] }));
    expect(r.regions.buyer.status).toBe("filled");
    expect(r.regions["line:l1"].status).toBe("filled");
    expect(r.missingForIssue).toEqual([]);
  });

  it("e-mail on send with no e-mail marks the buyer", () => {
    const r = composerRegions(input({ ...filledBuyer, emailOnSend: true, lineItems: [line({ description: "x" })] }));
    expect(r.regions.buyer.messageKey).toBe("invoices.errors.clientEmailRequired");
    expect(r.missingForIssue).toEqual(["buyer"]);
    expect(r.missingForDraft).toEqual([]);
  });

  it("due before issue is an error on dueDate, never missing", () => {
    const r = composerRegions(input({ issueDate: "2026-12-05", dueDate: "2026-12-01" }));
    expect(r.regions.dueDate.status).toBe("error");
    expect(r.regions.dueDate.messageKey).toBe("invoices.errors.dueBeforeIssue");
    expect(r.missingForDraft).toContain("dueDate");
  });

  it("EUR without a rate is missing; with a rate it clears; HUF has no region", () => {
    const missing = composerRegions(input({ currency: "EUR" }));
    expect(missing.regions.exchangeRate.status).toBe("missing");
    expect(missing.missingForDraft).toContain("exchangeRate");
    const ok = composerRegions(input({ currency: "EUR", exchangeRate: "390,5" }));
    expect(ok.regions.exchangeRate.status).toBe("filled");
    expect(ok.missingForDraft).not.toContain("exchangeRate");
  });

  it("a changed due date is filled, not default", () => {
    expect(composerRegions(input({ dueDate: "2026-12-30" })).regions.dueDate.status).toBe("filled");
  });

  it("derives defaults from the company defaults", () => {
    const company = { defaultPaymentTermDays: 15, defaultPaymentMethod: "card", defaultCurrency: "HUF" } as const;
    const r = composerRegions(input({ company: company as never, dueDate: addDaysIso(TODAY, 15), paymentMethod: "card" }));
    expect(r.regions.dueDate.status).toBe("default");
    expect(r.regions.paymentMethod.status).toBe("default");
  });

  it("attempted escalates missing to error", () => {
    const r = composerRegions(input({ attempted: true }));
    expect(r.regions.buyer.status).toBe("error");
    expect(r.regions["line:l1"].status).toBe("error");
    expect(r.regions.buyer.messageKey).toBe("invoices.errors.clientRequired");
  });

  it("edit mode has no default regions", () => {
    const r = composerRegions(input({ mode: "edit" }));
    expect(r.regions.issueDate.status).toBe("filled");
    expect(r.regions.currency.status).toBe("filled");
  });

  it("an incomplete company makes the seller an error; otherwise it is locked", () => {
    expect(composerRegions(input({ companyProfileIncomplete: true })).regions.seller.status).toBe("error");
    expect(composerRegions(input()).regions.seller.status).toBe("locked");
    expect(composerRegions(input({ companyProfileIncomplete: true })).missingForIssue).toContain("seller");
    expect(composerRegions(input({ companyProfileIncomplete: true })).missingForDraft).not.toContain("seller");
  });

  it("notes: default when equal to the company default note", () => {
    const r = composerRegions(input({ notes: "Köszi", company: { defaultNote: "Köszi" } as never }));
    expect(r.regions.notes.status).toBe("default");
    expect(composerRegions(input()).regions.notes.status).toBe("filled");
  });

  it("missingForDraft is empty exactly when the save validators pass (parity)", () => {
    const cases: Partial<ComposerRegionsInput>[] = [
      {},
      { ...filledBuyer },
      { ...filledBuyer, lineItems: [line({ description: "x" })] },
      { ...filledBuyer, lineItems: [line({ description: "x" })], currency: "EUR" },
      { ...filledBuyer, lineItems: [line({ description: "x" })], currency: "EUR", exchangeRate: "abc" },
      { ...filledBuyer, lineItems: [line({ description: "x" })], dueDate: "2020-01-01" },
      { clientName: "A", lineItems: [line({ description: "x" })] },
    ];
    for (const c of cases) {
      const i = input(c);
      const validatorsPass =
        validatePartnerStep(i.clientName).valid &&
        validateExchangeRateInput(i.exchangeRate, i.currency).valid &&
        validateDueDate(i.issueDate, i.dueDate).valid &&
        validateLineItemsStep(i.lineItems).valid;
      expect(composerRegions(i).missingForDraft.length === 0).toBe(validatorsPass);
      const addressOk = validateBuyerAddressStep(i).valid;
      expect(composerRegions(i).missingForIssue.length === 0).toBe(validatorsPass && addressOk);
    }
  });
});

describe("regionForFocusField", () => {
  it("maps the hook's focus fields to regions", () => {
    const lines = [line({ id: "a" }), line({ id: "b" })];
    expect(regionForFocusField("clientName", lines)).toBe("buyer");
    expect(regionForFocusField("clientZip", lines)).toBe("buyer");
    expect(regionForFocusField("exchangeRate", lines)).toBe("exchangeRate");
    expect(regionForFocusField("dueDate", lines)).toBe("dueDate");
    expect(regionForFocusField("lineItem-1-description", lines)).toBe("line:b");
    expect(regionForFocusField("nope", lines)).toBeNull();
    expect(regionForFocusField(null, lines)).toBeNull();
  });
});

describe("composerRegions - a line with a price but no description", () => {
  it("is an error that counts as missing, with its own message (it will not be issued)", () => {
    const r = composerRegions(
      input({ ...filledBuyer, lineItems: [line({ id: "a", description: "Munka", unitPrice: 100 }), line({ id: "b", unitPrice: 5000 })] })
    );
    expect(r.regions["line:b"]).toEqual({ status: "error", messageKey: "composer.region.lineDescriptionMissing" });
    expect(r.missingForIssue).toContain("line:b");
    // it is dropped from the document, so it does not block saving a draft
    expect(r.missingForDraft).not.toContain("line:b");
    expect(r.regions["line:a"]).toEqual({ status: "filled" });
  });

  it("a changed quantity alone counts too; the untouched empty starter line stays a quiet default", () => {
    const quantity = composerRegions(input({ ...filledBuyer, lineItems: [line({ id: "a", description: "x" }), line({ id: "b", quantity: 3 })] }));
    expect(quantity.regions["line:b"].status).toBe("error");
    const starter = composerRegions(input({ ...filledBuyer, lineItems: [line({ id: "a", description: "x" }), line({ id: "b" })] }));
    expect(starter.regions["line:b"].status).toBe("default");
    expect(starter.missingForIssue).toEqual([]);
  });

  it("as the only line it blocks the draft with the more specific message", () => {
    const r = composerRegions(input({ ...filledBuyer, lineItems: [line({ id: "a", unitPrice: 5000 })] }));
    expect(r.regions["line:a"].messageKey).toBe("composer.region.lineDescriptionMissing");
    expect(r.missingForDraft).toContain("line:a");
  });
});
