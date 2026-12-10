// lib/invoices/service.test.ts
const now = new Date();

function dbInvoiceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv-x",
    userId: "user-1",
    companyId: null,
    clientId: null,
    invoiceNumber: "INV-2026-001",
    documentType: "invoice",
    clientName: "Acme Kft.",
    clientTaxNumber: "12345678-1-23",
    clientZipCode: "1011",
    clientCity: "Budapest",
    clientAddress: "Fő utca 1.",
    clientCountry: "Magyarország",
    clientEuVatNumber: null,
    issueDate: "2026-06-01",
    dueDate: "2026-06-15",
    status: "draft",
    currency: "EUR",
    exchangeRate: null,
    notes: null,
    paymentLink: null,
    paymentMethod: null,
    paidAt: null,
    paidAmount: null,
    originalInvoiceId: null,
    modifiesInvoiceId: null,
    modificationIndex: null,
    convertedFromInvoiceId: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function dbLineItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "line-x",
    invoiceId: "inv-x",
    description: "Consulting",
    quantity: "2",
    unitPrice: "100",
    vatRate: 27,
    vatCategory: "normal",
    vatExemptionReason: null,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/** Queue of rows returned by successive `db.select().from(...).where(...)` calls, in call order. */
let mockSelectQueue: unknown[][] = [];
/** Queue of `lastNumber` values for the numbering module's insert-on-conflict upsert. */
let mockSequenceQueue: number[] = [];

/**
 * Rows returned by `tx.select(...).where(...).for("update")` — the finalize
 * transaction's lock on the invoice row. Empty (the default) means "not
 * finalized by anyone else", so the finalize proceeds.
 */
let mockLockQueue: unknown[][] = [];
/** Rows returned by a guarded `delete ... returning`; default = one row deleted. */
let mockDeleteReturning: unknown[][] = [];

/**
 * `where()` result: awaitable (shifts mockSelectQueue lazily, on await) and
 * chainable via `.for("update")` (shifts mockLockQueue instead), so the
 * transaction's row-lock read never consumes a plain-select queue entry.
 */
function mockWhereResult() {
  let pending: Promise<unknown[]> | undefined;
  const rows = () => (pending ??= Promise.resolve(mockSelectQueue.shift() ?? []));
  return {
    then: (onFulfilled?: (v: unknown[]) => unknown, onRejected?: (e: unknown) => unknown) =>
      rows().then(onFulfilled, onRejected),
    catch: (onRejected?: (e: unknown) => unknown) => rows().catch(onRejected),
    for: jest.fn(() => Promise.resolve(mockLockQueue.shift() ?? [])),
  };
}

// Recurring-origin lookup (lib/recurring/origin.ts) is covered in the recurring
// tests; these suites model ordinary drafts only unless a test says otherwise.
jest.mock("@/lib/recurring/origin", () => ({ getRecurringOrigin: jest.fn().mockResolvedValue(null) }));

jest.mock("@/db", () => ({
  db: {
    select: jest.fn(() => ({
      from: jest.fn(() => ({
        where: jest.fn(() => mockWhereResult()),
      })),
    })),
    insert: jest.fn(() => ({
      values: jest.fn(() => {
        // Awaitable directly (plain invoice/line-item insert) AND chainable via
        // onConflictDoUpdate().returning() (document_sequence upsert in numbering.ts).
        const resolved = Promise.resolve(undefined);
        return {
          then: resolved.then.bind(resolved),
          catch: resolved.catch.bind(resolved),
          onConflictDoUpdate: jest.fn(() => ({
            returning: jest.fn(() =>
              Promise.resolve([{ lastNumber: mockSequenceQueue.shift() ?? 1 }])
            ),
          })),
        };
      }),
    })),
    update: jest.fn(() => ({
      set: jest.fn(() => ({
        where: jest.fn(() => Promise.resolve(undefined)),
      })),
    })),
    delete: jest.fn(() => ({
      where: jest.fn(() => {
        const resolved = Promise.resolve(undefined);
        return {
          then: resolved.then.bind(resolved),
          catch: resolved.catch.bind(resolved),
          returning: jest.fn(() => Promise.resolve(mockDeleteReturning.shift() ?? [{ id: "deleted" }])),
        };
      }),
    })),
  },
}));

// The finalize transaction (db/transaction.ts) runs against the same mocked
// db, so every existing assertion on db.insert/update/delete keeps holding;
// lib/invoices/atomic-numbering.test.ts covers commit/rollback semantics.
jest.mock("@/db/transaction", () => ({
  runInTransaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) =>
    fn(jest.requireMock("@/db").db)
  ),
}));

// Finalizing reads the live PDF appearance to freeze onto the document
// (covered in atomic-numbering.test.ts); the db mock here doesn't model it.
jest.mock("@/lib/invoices/pdf-template/service", () => ({
  getPdfTemplate: jest.fn().mockResolvedValue({}),
}));

// Every service.ts test in this file numbers a document (or doesn't) via
// the real db mock above — the company profile itself is mocked separately
// here so those tests never need to also queue a company select. Defaults
// to a complete profile so every existing finalize/storno/etc. test below
// keeps numbering exactly as before; the "company profile incomplete"
// tests override this per-call with mockResolvedValueOnce.
jest.mock("@/lib/companies/service", () => ({
  getCompanyByUserId: jest.fn().mockResolvedValue({
    name: "Acme Kft.",
    taxNumber: "12345678-1-23",
    zipCode: "1011",
    city: "Budapest",
    address: "Fő utca 1.",
  }),
}));

// The advance-deduction conflict query is exercised in advance-store.test.ts;
// here the service only needs to be seen calling it with the right scope.
const mockFindDeducted = jest.fn();
jest.mock("@/lib/invoices/advance-store", () => ({
  findDeductedAdvanceIds: (...args: unknown[]) => mockFindDeducted(...args),
}));
// Partner auto-save is covered in lib/clients/auto-save.test.ts; here only the
// post-commit hook wiring in upsertInvoice is asserted.
jest.mock("@/lib/clients/auto-save", () => ({
  autoSavePartnerForInvoice: jest.fn(),
}));

import { db } from "@/db";
import { autoSavePartnerForInvoice } from "@/lib/clients/auto-save";
import { getCompanyByUserId } from "@/lib/companies/service";
import {
  buildInvoiceListWhere,
  buildStornoLineItems,
  CompanyProfileIncompleteError,
  convertProformaToInvoice,
  createModificationDraft,
  createStornoInvoice,
  deleteDraftInvoiceById,
  duplicateInvoice,
  finalizeInvoice,
  findExistingConversion,
  findInvoicesReferencing,
  findLiveConversionsForProformas,
  listInvoicesInDateRange,
  EuBuyerVatNumberMissingError,
  LegacyVatCategoryError,
  markInvoicePaid,
  upsertInvoice,
  getInvoiceStats,
} from "@/lib/invoices/service";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import { getRecurringOrigin } from "@/lib/recurring/origin";

const mockDb = db as unknown as {
  select: jest.Mock;
  insert: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
};

const mockGetCompanyByUserId = getCompanyByUserId as jest.MockedFunction<
  typeof getCompanyByUserId
>;

jest.mock("@/lib/id", () => ({
  createId: jest
    .fn()
    .mockReturnValueOnce("new-inv-id")
    .mockReturnValueOnce("new-line-id")
    .mockReturnValueOnce("storno-inv-id")
    .mockReturnValueOnce("storno-line-id")
    .mockReturnValueOnce("modify-inv-id")
    .mockReturnValueOnce("modify-line-id")
    .mockReturnValueOnce("modify-line-copy-id")
    .mockReturnValueOnce("converted-inv-id")
    .mockReturnValueOnce("converted-line-id"),
}));

beforeEach(() => {
  mockSelectQueue = [];
  mockDeleteReturning = [];
  mockLockQueue = [];
  mockSequenceQueue = [];
  mockDb.select.mockClear();
  mockDb.insert.mockClear();
  mockDb.update.mockClear();
  mockDb.delete.mockClear();
});

describe("duplicateInvoice", () => {
  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-07-01T12:00:00.000Z"));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  it("creates a draft copy with a blank number (never -COPY)", () => {
    const source = makeInvoice();
    const copy = duplicateInvoice(source);
    expect(copy.id).toBe("new-inv-id");
    expect(copy.invoiceNumber).toBe("");
    expect(copy.status).toBe("draft");
    expect(copy.lineItems[0].id).toBe("new-line-id");
    expect(copy.createdAt).toBe("2026-07-01T12:00:00.000Z");
  });

  it("resets storno/modify document type back to a plain invoice", () => {
    const source = makeInvoice({ documentType: "storno", originalInvoiceId: "inv-orig" });
    const copy = duplicateInvoice(source);
    expect(copy.documentType).toBe("invoice");
    expect(copy.originalInvoiceId).toBeUndefined();
  });

  it("clears payment fields on the copy", () => {
    const source = makeInvoice({ paymentMethod: "cash", paidAmount: 100, paidAt: "2026-01-01" });
    const copy = duplicateInvoice(source);
    expect(copy.paymentMethod).toBeUndefined();
    expect(copy.paidAmount).toBeUndefined();
    expect(copy.paidAt).toBeUndefined();
  });

  // AC12: duplicate keeps the source's fulfillmentDate (already spread
  // ...source; a regression guard, not new logic).
  it("keeps the source's fulfillmentDate", () => {
    const source = makeInvoice({ fulfillmentDate: "2026-06-20" });
    const copy = duplicateInvoice(source);
    expect(copy.fulfillmentDate).toBe("2026-06-20");
  });
});

describe("buildStornoLineItems", () => {
  it("negates quantities and assigns new ids", () => {
    const source = makeInvoice({ lineItems: [makeLineItem({ quantity: 2 })] });
    const items = buildStornoLineItems(source);
    expect(items[0].quantity).toBe(-2);
    expect(items[0].id).not.toBe(source.lineItems[0].id);
  });
});

describe("createStornoInvoice", () => {
  it("creates a new finalized storno document and cancels the original", async () => {
    const source = makeInvoice({
      id: "inv-orig",
      invoiceNumber: "INV-2026-001",
      fulfillmentDate: "2026-05-28",
    });

    // Storno is finalized immediately, so it allocates a number from the shared invoice sequence.
    mockSequenceQueue = [2];

    // Inside upsertInvoice: getInvoiceById(storno.id) -> not found, then re-fetch after insert.
    mockSelectQueue = [
      [], // getInvoiceById before insert: no existing row
      [
        dbInvoiceRow({
          id: "storno-inv-id",
          invoiceNumber: "INV-2026-002",
          documentType: "storno",
          status: "sent",
          originalInvoiceId: "inv-orig",
          fulfillmentDate: "2026-05-28",
        }),
      ],
      [dbLineItemRow({ id: "storno-line-id", invoiceId: "storno-inv-id", quantity: "-2" })],
    ];

    const saved = await createStornoInvoice("user-1", source);

    expect(saved.id).toBe("storno-inv-id");
    expect(saved.documentType).toBe("storno");
    expect(saved.originalInvoiceId).toBe("inv-orig");
    expect(saved.status).toBe("sent");
    expect(saved.lineItems[0].quantity).toBe(-2);
    // AC12: the storno document keeps the source's fulfillmentDate.
    expect(saved.fulfillmentDate).toBe("2026-05-28");

    // The original invoice was flipped to cancelled via a direct update.
    expect(mockDb.update).toHaveBeenCalledTimes(1);
  });

  it("refuses to number a storno document when the company profile is incomplete", async () => {
    const source = makeInvoice({ id: "inv-orig", invoiceNumber: "INV-2026-001" });
    mockGetCompanyByUserId.mockResolvedValueOnce({ name: "Acme Kft." }); // missing taxNumber/address/city/zipCode

    mockSelectQueue = [
      [], // getInvoiceById(storno.id) before insert: no existing row
    ];

    await expect(createStornoInvoice("user-1", source)).rejects.toThrow(
      CompanyProfileIncompleteError
    );
    // Never flipped the original to cancelled — the whole operation aborted first.
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});

describe("createModificationDraft", () => {
  it("creates a minimal draft pointing at the source with modificationIndex 1", async () => {
    const source = makeInvoice({
      id: "inv-orig",
      invoiceNumber: "INV-2026-001",
      fulfillmentDate: "2026-06-10",
    });

    mockSelectQueue = [
      [], // findInvoicesReferencing(modifiesInvoiceId) -> no prior corrections
      [], // getInvoiceById(draft.id) before insert: no existing row
      [
        dbInvoiceRow({
          id: "modify-inv-id",
          invoiceNumber: "",
          documentType: "modify",
          status: "draft",
          modifiesInvoiceId: "inv-orig",
          modificationIndex: 1,
          fulfillmentDate: "2026-06-10",
        }),
      ],
      [dbLineItemRow({ id: "modify-line-id", invoiceId: "modify-inv-id" })],
    ];

    const draft = await createModificationDraft("user-1", source);

    expect(draft.id).toBe("modify-inv-id");
    expect(draft.documentType).toBe("modify");
    expect(draft.status).toBe("draft");
    expect(draft.invoiceNumber).toBe("");
    expect(draft.modifiesInvoiceId).toBe("inv-orig");
    expect(draft.modificationIndex).toBe(1);
    // AC12: the helyesbítő draft keeps the source's fulfillmentDate.
    expect(draft.fulfillmentDate).toBe("2026-06-10");
  });

});

describe("convertProformaToInvoice", () => {
  it("persists the built draft via upsertInvoice and never allocates a number (AC8)", async () => {
    const source = makeInvoice({
      id: "proforma-1",
      documentType: "proforma",
      status: "proforma",
      invoiceNumber: "DBK-2026-00001",
      issueDate: "2026-09-01",
      dueDate: "2026-09-09",
    });

    // Inside upsertInvoice: getInvoiceById(draft.id) -> not found, then re-fetch after insert.
    mockSelectQueue = [
      [], // getInvoiceById before insert: no existing row
      [
        dbInvoiceRow({
          id: "converted-inv-id",
          invoiceNumber: "",
          documentType: "invoice",
          status: "draft",
          convertedFromInvoiceId: "proforma-1",
        }),
      ],
      [dbLineItemRow({ id: "converted-line-id", invoiceId: "converted-inv-id" })],
    ];

    const saved = await convertProformaToInvoice("user-1", source);

    expect(saved.id).toBe("converted-inv-id");
    expect(saved.documentType).toBe("invoice");
    expect(saved.status).toBe("draft");
    expect(saved.invoiceNumber).toBe("");
    expect(saved.convertedFromInvoiceId).toBe("proforma-1");

    // A draft never burns a document_sequence number: only the invoice row
    // insert and the line-item insert happen, no document_sequence upsert.
    expect(mockDb.insert).toHaveBeenCalledTimes(2);
  });
});

describe("findExistingConversion", () => {
  it("returns the non-cancelled invoice pointing at the proforma (AC9)", async () => {
    mockSelectQueue = [
      [
        dbInvoiceRow({
          id: "conv-1",
          documentType: "invoice",
          status: "draft",
          convertedFromInvoiceId: "proforma-1",
        }),
      ],
      [dbLineItemRow({ invoiceId: "conv-1" })],
    ];

    const result = await findExistingConversion("user-1", "proforma-1");
    expect(result?.id).toBe("conv-1");
  });

  it("returns null when the only match is cancelled (AC9)", async () => {
    mockSelectQueue = [
      [
        dbInvoiceRow({
          id: "conv-1",
          documentType: "invoice",
          status: "cancelled",
          convertedFromInvoiceId: "proforma-1",
        }),
      ],
      [dbLineItemRow({ invoiceId: "conv-1" })],
    ];

    const result = await findExistingConversion("user-1", "proforma-1");
    expect(result).toBeNull();
  });
});

describe("findLiveConversionsForProformas", () => {
  it("maps each díjbekérő id to the id of its non-cancelled conversion (AC11)", async () => {
    mockSelectQueue = [
      [
        { id: "conv-1", convertedFromInvoiceId: "proforma-1" },
        { id: "conv-2", convertedFromInvoiceId: "proforma-2" },
      ],
    ];

    const result = await findLiveConversionsForProformas("user-1", ["proforma-1", "proforma-2", "proforma-3"]);

    expect(result).toEqual({
      "proforma-1": "conv-1",
      "proforma-2": "conv-2",
    });
    expect(mockDb.select).toHaveBeenCalledTimes(1);
  });

  it("skips cancelled conversions entirely — the query never returns them (AC11)", async () => {
    // The query itself filters status <> "cancelled", so a proforma whose
    // only conversion was cancelled simply has no row here.
    mockSelectQueue = [[]];

    const result = await findLiveConversionsForProformas("user-1", ["proforma-1"]);

    expect(result).toEqual({});
  });

  it("short-circuits to {} for an empty input array, with no DB query (AC11)", async () => {
    const result = await findLiveConversionsForProformas("user-1", []);

    expect(result).toEqual({});
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe("findInvoicesReferencing", () => {
  it("queries the convertedFromInvoiceId column (AC10)", async () => {
    mockSelectQueue = [
      [dbInvoiceRow({ id: "conv-1", convertedFromInvoiceId: "proforma-1" })],
      [dbLineItemRow({ invoiceId: "conv-1" })],
    ];

    const rows = await findInvoicesReferencing("user-1", "convertedFromInvoiceId", "proforma-1");
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("conv-1");
  });

  it("still supports originalInvoiceId and modifiesInvoiceId unchanged (AC10)", async () => {
    mockSelectQueue = [
      [dbInvoiceRow({ id: "storno-a", originalInvoiceId: "inv-orig" })],
      [dbLineItemRow({ invoiceId: "storno-a" })],
    ];
    const stornoRows = await findInvoicesReferencing("user-1", "originalInvoiceId", "inv-orig");
    expect(stornoRows[0].id).toBe("storno-a");

    mockSelectQueue = [
      [dbInvoiceRow({ id: "modify-a", modifiesInvoiceId: "inv-orig" })],
      [dbLineItemRow({ invoiceId: "modify-a" })],
    ];
    const modifyRows = await findInvoicesReferencing("user-1", "modifiesInvoiceId", "inv-orig");
    expect(modifyRows[0].id).toBe("modify-a");
  });
});

describe("markInvoicePaid", () => {
  it("records full payment and derives status paid", async () => {
    mockSelectQueue = [
      // getInvoiceById(id) inside markInvoicePaid
      [dbInvoiceRow({ id: "inv-1", status: "sent", dueDate: "2026-12-31" })],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
      // getInvoiceById inside upsertInvoice (existing row found)
      [dbInvoiceRow({ id: "inv-1", status: "sent", dueDate: "2026-12-31" })],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
      // getInvoiceById after save
      [
        dbInvoiceRow({
          id: "inv-1",
          status: "paid",
          dueDate: "2026-12-31",
          paymentMethod: "transfer",
          paidAmount: "1000",
          paidAt: now,
        }),
      ],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
    ];

    const result = await markInvoicePaid("user-1", "inv-1", { paymentMethod: "transfer" });

    expect(result?.status).toBe("paid");
    expect(result?.paymentMethod).toBe("transfer");
    expect(result?.paidAmount).toBe(1000);
  });

  it("returns null when the invoice doesn't exist", async () => {
    mockSelectQueue = [[]];
    const result = await markInvoicePaid("user-1", "missing", {});
    expect(result).toBeNull();
  });

  it("accumulates a second partial payment instead of overwriting the first", async () => {
    // Invoice total is 1000; 400 was already paid (partially_paid). A
    // second 300 payment should land on 700 total paid, not overwrite the
    // recorded amount down to 300.
    mockSelectQueue = [
      // getInvoiceById(id) inside markInvoicePaid
      [dbInvoiceRow({ id: "inv-1", status: "partially_paid", dueDate: "2026-12-31", paidAmount: "400" })],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
      // getInvoiceById inside upsertInvoice (existing row found)
      [dbInvoiceRow({ id: "inv-1", status: "partially_paid", dueDate: "2026-12-31", paidAmount: "400" })],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
      // getInvoiceById after save
      [
        dbInvoiceRow({
          id: "inv-1",
          status: "partially_paid",
          dueDate: "2026-12-31",
          paymentMethod: "transfer",
          paidAmount: "700",
          paidAt: now,
        }),
      ],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
    ];

    const result = await markInvoicePaid("user-1", "inv-1", {
      paymentMethod: "transfer",
      paidAmount: 300,
    });

    expect(result?.status).toBe("partially_paid");
    expect(result?.paidAmount).toBe(700);
  });

  it("defaults the payment amount to the outstanding balance, not the full total, for an already-partially-paid invoice", async () => {
    // 400 of a 1000 total already paid, no paidAmount override supplied —
    // the remaining 600 should be recorded, taking the invoice to fully
    // paid (1000), not 400 (the total, silently overwriting) or 400+1000.
    mockSelectQueue = [
      [dbInvoiceRow({ id: "inv-1", status: "partially_paid", dueDate: "2026-12-31", paidAmount: "400" })],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
      [dbInvoiceRow({ id: "inv-1", status: "partially_paid", dueDate: "2026-12-31", paidAmount: "400" })],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
      [
        dbInvoiceRow({
          id: "inv-1",
          status: "paid",
          dueDate: "2026-12-31",
          paymentMethod: "cash",
          paidAmount: "1000",
          paidAt: now,
        }),
      ],
      [dbLineItemRow({ invoiceId: "inv-1", quantity: "1", unitPrice: "1000", vatRate: 0 })],
    ];

    const result = await markInvoicePaid("user-1", "inv-1", { paymentMethod: "cash" });

    expect(result?.status).toBe("paid");
    expect(result?.paidAmount).toBe(1000);
  });
});

describe("issuing a recurring-origin draft (owner-gated issue rules)", () => {
  const mockOrigin = getRecurringOrigin as jest.Mock;
  const queueDraft = (over: Record<string, unknown> = {}) => {
    const row = dbInvoiceRow({ id: "inv-r", status: "draft", invoiceNumber: "", documentType: "invoice", fulfillmentDate: null, ...over });
    mockSelectQueue = [
      [row], [dbLineItemRow({ invoiceId: "inv-r" })], // finalizeInvoice
      [row], [dbLineItemRow({ invoiceId: "inv-r" })], // upsertInvoice existing
      [dbInvoiceRow({ id: "inv-r", status: "unpaid", invoiceNumber: "INV-2026-00001" })],
      [dbLineItemRow({ invoiceId: "inv-r" })],
    ];
  };
  afterEach(() => mockOrigin.mockResolvedValue(null));

  it("refuses without a teljesítés date: no number allocated, nothing written", async () => {
    mockOrigin.mockResolvedValue({ periodDate: "2026-06-01", templateId: "t1" });
    queueDraft();
    const result = await finalizeInvoice("user-1", "inv-r");
    expect(result).toEqual({ ok: false, reason: "fulfillment_date_required" });
    expect(mockOrigin).toHaveBeenCalledWith("user-1", "inv-r");
    expect(mockDb.insert).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("with a date it issues, resetting the stale issue date to today and moving the due date by the same days", async () => {
    mockOrigin.mockResolvedValue({ periodDate: "2026-06-01", templateId: null });
    mockSequenceQueue = [1];
    queueDraft({ fulfillmentDate: "2026-06-03", issueDate: "2026-06-01", dueDate: "2026-06-09" });
    const result = await finalizeInvoice("user-1", "inv-r");
    expect(result.ok).toBe(true);
    const set = mockDb.update.mock.results[0].value.set.mock.calls[0][0] as Record<string, string>;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(new Date());
    expect(set.issueDate).toBe(today);
    expect(set.fulfillmentDate).toBe("2026-06-03");
    const shift = Math.round((Date.parse(today) - Date.parse("2026-06-01")) / 86_400_000);
    expect(set.dueDate).toBe(new Date(Date.parse("2026-06-09") + shift * 86_400_000).toISOString().slice(0, 10));
  });

  it("an ordinary draft keeps the old behaviour: no origin, no fulfilment requirement", async () => {
    mockOrigin.mockResolvedValue(null);
    mockSequenceQueue = [1];
    queueDraft();
    expect((await finalizeInvoice("user-1", "inv-r")).ok).toBe(true);
  });

  it("saving an already-issued invoice that has a run row skips the rules (issued to issued)", async () => {
    mockOrigin.mockClear();
    mockOrigin.mockResolvedValue({ periodDate: "2026-06-01", templateId: "t1" });
    const issuedRow = dbInvoiceRow({ id: "inv-r", status: "unpaid", invoiceNumber: "INV-2026-00001", fulfillmentDate: null });
    mockSelectQueue = [[issuedRow], [dbLineItemRow({ invoiceId: "inv-r" })], [issuedRow], [dbLineItemRow({ invoiceId: "inv-r" })]];
    await expect(
      upsertInvoice("user-1", makeInvoice({ id: "inv-r", status: "unpaid", invoiceNumber: "INV-2026-00001", fulfillmentDate: undefined }))
    ).resolves.not.toThrow();
    expect(mockOrigin).not.toHaveBeenCalled();
  });

  it("only looks the origin up when a draft actually leaves draft", async () => {
    mockOrigin.mockClear();
    mockSelectQueue = [[dbInvoiceRow({ id: "inv-r", status: "draft", invoiceNumber: "" })], [dbLineItemRow({ invoiceId: "inv-r" })], [dbInvoiceRow({ id: "inv-r", status: "draft" })], [dbLineItemRow({ invoiceId: "inv-r" })]];
    await upsertInvoice("user-1", makeInvoice({ id: "inv-r", status: "draft", invoiceNumber: "" }));
    expect(mockOrigin).not.toHaveBeenCalled();
  });
});

describe("finalizeInvoice", () => {
  it("returns not_found for a missing/foreign invoice", async () => {
    mockSelectQueue = [[]];
    const result = await finalizeInvoice("user-1", "missing");
    expect(result).toEqual({ ok: false, reason: "not_found" });
  });

  it("returns not_draft without allocating a number when the invoice isn't a draft", async () => {
    mockSelectQueue = [
      [dbInvoiceRow({ id: "inv-1", status: "sent" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
    ];
    const result = await finalizeInvoice("user-1", "inv-1");
    expect(result).toEqual({ ok: false, reason: "not_draft" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("returns buyer_address_missing without allocating a number when the buyer has no address (Áfa tv. 169. § e)", async () => {
    mockSelectQueue = [
      [
        dbInvoiceRow({
          id: "inv-1",
          status: "draft",
          invoiceNumber: "",
          clientZipCode: null,
          clientCity: null,
          clientAddress: null,
        }),
      ],
      [dbLineItemRow({ invoiceId: "inv-1" })],
    ];
    const result = await finalizeInvoice("user-1", "inv-1");
    expect(result).toEqual({ ok: false, reason: "buyer_address_missing" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("finalizes a draft invoice to status unpaid and allocates the next number", async () => {
    mockSequenceQueue = [7];
    mockSelectQueue = [
      // getInvoiceById(id) in finalizeInvoice
      [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "", documentType: "invoice" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
      // getInvoiceById inside upsertInvoice (existing row found)
      [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "", documentType: "invoice" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
      // getInvoiceById after save
      [
        dbInvoiceRow({
          id: "inv-1",
          status: "unpaid",
          invoiceNumber: "INV-2026-00007",
          documentType: "invoice",
        }),
      ],
      [dbLineItemRow({ invoiceId: "inv-1" })],
    ];

    const result = await finalizeInvoice("user-1", "inv-1");
    expect(result).toEqual({
      ok: true,
      invoice: expect.objectContaining({ status: "unpaid", invoiceNumber: "INV-2026-00007" }),
    });
  });

  it("finalizes a proforma draft to status proforma, not unpaid", async () => {
    mockSequenceQueue = [1];
    mockSelectQueue = [
      [
        dbInvoiceRow({
          id: "proforma-1",
          status: "draft",
          invoiceNumber: "",
          documentType: "proforma",
        }),
      ],
      [dbLineItemRow({ invoiceId: "proforma-1" })],
      [
        dbInvoiceRow({
          id: "proforma-1",
          status: "draft",
          invoiceNumber: "",
          documentType: "proforma",
        }),
      ],
      [dbLineItemRow({ invoiceId: "proforma-1" })],
      [
        dbInvoiceRow({
          id: "proforma-1",
          status: "proforma",
          invoiceNumber: "DBK-2026-00001",
          documentType: "proforma",
        }),
      ],
      [dbLineItemRow({ invoiceId: "proforma-1" })],
    ];

    const result = await finalizeInvoice("user-1", "proforma-1");
    expect(result).toEqual({
      ok: true,
      invoice: expect.objectContaining({ status: "proforma", invoiceNumber: "DBK-2026-00001" }),
    });
  });

  it("refuses to finalize (and never allocates a number) when the company profile is incomplete", async () => {
    mockGetCompanyByUserId.mockResolvedValueOnce({
      name: "Acme Kft.",
      taxNumber: "",
      zipCode: "",
      city: "",
      address: "",
    });
    mockSelectQueue = [
      [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "", documentType: "invoice" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
    ];

    const result = await finalizeInvoice("user-1", "inv-1");
    expect(result).toEqual({
      ok: false,
      reason: "company_profile_incomplete",
      missingFields: ["taxNumber", "zipCode", "city", "address"],
    });
    expect(mockDb.insert).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("refuses to finalize reverse charge for a buyer without a Hungarian tax number (never allocates a number)", async () => {
    mockSelectQueue = [
      [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "", documentType: "invoice", clientTaxNumber: null })],
      [dbLineItemRow({ invoiceId: "inv-1", vatCategory: "FAD", vatRate: 0 })],
      [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "", documentType: "invoice", clientTaxNumber: null })],
      [dbLineItemRow({ invoiceId: "inv-1", vatCategory: "FAD", vatRate: 0 })],
    ];
    const result = await finalizeInvoice("user-1", "inv-1");
    expect(result).toEqual({ ok: false, reason: "vat_choice_not_allowed", problem: "reverseChargeNeedsTaxNumber", lineIndex: 0 });
    expect(mockDb.insert).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("refuses to finalize AAM from a VAT-registered seller and TAM without a legal reference", async () => {
    for (const [line, problem] of [
      [{ vatCategory: "AAM", vatRate: 0 }, "aamNotExempt"],
      [{ vatCategory: "TAM", vatRate: 0, vatExemptionReason: null }, "tamNeedsActivity"],
    ] as const) {
      mockSelectQueue = [
        [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "", documentType: "invoice" })],
        [dbLineItemRow({ invoiceId: "inv-1", ...line })],
        [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "", documentType: "invoice" })],
        [dbLineItemRow({ invoiceId: "inv-1", ...line })],
      ];
      const result = await finalizeInvoice("user-1", "inv-1");
      expect(result).toMatchObject({ ok: false, reason: "vat_choice_not_allowed", problem });
    }
  });

  it("finalizes a proforma with no buyer address at all — a díjbekérő isn't an accounting document", async () => {
    mockSequenceQueue = [1];
    const proformaRowNoAddress = (overrides: Record<string, unknown> = {}) =>
      dbInvoiceRow({
        id: "proforma-1",
        documentType: "proforma",
        clientZipCode: null,
        clientCity: null,
        clientAddress: null,
        ...overrides,
      });
    mockSelectQueue = [
      [proformaRowNoAddress({ status: "draft", invoiceNumber: "" })],
      [dbLineItemRow({ invoiceId: "proforma-1" })],
      [proformaRowNoAddress({ status: "draft", invoiceNumber: "" })],
      [dbLineItemRow({ invoiceId: "proforma-1" })],
      [proformaRowNoAddress({ status: "proforma", invoiceNumber: "DBK-2026-00001" })],
      [dbLineItemRow({ invoiceId: "proforma-1" })],
    ];

    const result = await finalizeInvoice("user-1", "proforma-1");
    expect(result).toEqual({
      ok: true,
      invoice: expect.objectContaining({ status: "proforma", invoiceNumber: "DBK-2026-00001" }),
    });
  });
});

describe("deleteDraftInvoiceById", () => {
  it("returns not_found for a missing/foreign invoice, without deleting", async () => {
    mockSelectQueue = [[]];
    const result = await deleteDraftInvoiceById("user-1", "missing");
    expect(result).toBe("not_found");
    expect(mockDb.delete).not.toHaveBeenCalled();
  });

  it("returns not_draft for a finalized invoice, without deleting", async () => {
    mockSelectQueue = [
      [dbInvoiceRow({ id: "inv-1", status: "sent" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
    ];
    const result = await deleteDraftInvoiceById("user-1", "inv-1");
    expect(result).toBe("not_draft");
    expect(mockDb.delete).not.toHaveBeenCalled();
  });

  it("deletes nothing and returns not_draft when the status changed between check and delete", async () => {
    mockDeleteReturning = [[]];
    mockSelectQueue = [
      [dbInvoiceRow({ id: "inv-1", status: "draft" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
    ];
    const result = await deleteDraftInvoiceById("user-1", "inv-1");
    expect(result).toBe("not_draft");
  });

  it("deletes a draft invoice", async () => {
    mockSelectQueue = [
      // draft-status pre-check
      [dbInvoiceRow({ id: "inv-1", status: "draft" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
      // deleteInvoiceById's own existence re-check
      [dbInvoiceRow({ id: "inv-1", status: "draft" })],
      [dbLineItemRow({ invoiceId: "inv-1" })],
    ];
    const result = await deleteDraftInvoiceById("user-1", "inv-1");
    expect(result).toBe("deleted");
    expect(mockDb.delete).toHaveBeenCalledTimes(1);
  });
});

describe("listInvoicesInDateRange", () => {
  function invoicePageChain(rows: unknown[]) {
    return {
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      offset: jest.fn(() => Promise.resolve(rows)),
    };
  }

  function lineItemChain(rows: unknown[]) {
    return {
      from: jest.fn().mockReturnThis(),
      where: jest.fn(() => Promise.resolve(rows)),
    };
  }

  it("paginates through full pages and stops at a short page (SQL date filter, not JS filtering)", async () => {
    const page1 = Array.from({ length: 500 }, (_, i) =>
      dbInvoiceRow({ id: `inv-${i}`, issueDate: "2026-03-01" })
    );
    const page2 = [dbInvoiceRow({ id: "inv-500", issueDate: "2026-03-02" })];

    mockDb.select
      .mockImplementationOnce(() => invoicePageChain(page1))
      .mockImplementationOnce(() => lineItemChain([]))
      .mockImplementationOnce(() => invoicePageChain(page2))
      .mockImplementationOnce(() => lineItemChain([]));

    const invoices = await listInvoicesInDateRange("user-1", "2026-01-01", "2026-12-31");

    expect(invoices).toHaveLength(501);
    // 2 pages x (1 invoice select + 1 line-item select) = 4 db.select calls total.
    expect(mockDb.select).toHaveBeenCalledTimes(4);
  });

  it("stops immediately when the first page is empty", async () => {
    mockDb.select.mockImplementationOnce(() => invoicePageChain([]));

    const invoices = await listInvoicesInDateRange("user-1", "2026-01-01", "2026-12-31");

    expect(invoices).toHaveLength(0);
    expect(mockDb.select).toHaveBeenCalledTimes(1);
  });
});

describe("buildInvoiceListWhere", () => {
  // Walks a drizzle SQL object's queryChunks recursively and collects every
  // `.name` found on a chunk (a Column has a `.name`) — asserts structurally
  // that the clause references the right columns, without depending on
  // drizzle's rendered SQL string format (AC3.1, AC3.2).
  function collectColumnNames(node: unknown, names: Set<string> = new Set()): Set<string> {
    if (!node || typeof node !== "object") return names;
    const obj = node as Record<string, unknown>;
    if (typeof obj.name === "string") {
      names.add(obj.name);
    }
    const chunks = obj.queryChunks;
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) collectColumnNames(chunk, names);
    }
    return names;
  }

  it("references both the currency and exchange_rate columns when needsExchangeRate is set (AC3.1)", () => {
    const where = buildInvoiceListWhere("user-1", { needsExchangeRate: true });
    const sql = (where as { getSQL?: () => unknown }).getSQL?.() ?? where;
    const names = [...collectColumnNames(sql)];
    expect(names).toEqual(expect.arrayContaining(["currency", "exchange_rate"]));
  });

  it("keeps drafts and díjbekérők out of the missing-rate set — only an issued document can be blocked", () => {
    const where = buildInvoiceListWhere("user-1", { needsExchangeRate: true });
    const sql = (where as { getSQL?: () => unknown }).getSQL?.() ?? where;
    const names = [...collectColumnNames(sql)];
    expect(names).toEqual(expect.arrayContaining(["status", "document_type"]));
  });

  it("references neither column when needsExchangeRate is not set (AC3.2)", () => {
    const where = buildInvoiceListWhere("user-1", {});
    const sql = (where as { getSQL?: () => unknown }).getSQL?.() ?? where;
    const names = collectColumnNames(sql);
    expect(names.has("currency")).toBe(false);
    expect(names.has("exchange_rate")).toBe(false);
  });
});

// Walks a drizzle SQL tree and returns its literal text pieces (StringChunk
// values) — drizzle objects are circular, so JSON.stringify is not an option.
function sqlLiteralText(node: unknown, out: string[] = []): string {
  if (node && typeof node === "object") {
    const n = node as { queryChunks?: unknown[]; value?: unknown };
    if (Array.isArray(n.value)) out.push(...n.value.filter((v): v is string => typeof v === "string"));
    if (Array.isArray(n.queryChunks)) for (const chunk of n.queryChunks) sqlLiteralText(chunk, out);
  }
  return out.join("");
}

describe("buildInvoiceListWhere — navFailed", () => {
  it("filters on the latest nav_submission being error/aborted, in SQL", () => {
    const where = buildInvoiceListWhere("user-1", { navFailed: true });
    const text = sqlLiteralText((where as { getSQL?: () => unknown }).getSQL?.() ?? where);
    expect(text).toContain("nav_submission");
    expect(text).toContain("'error', 'aborted'");
    expect(text).toContain("s2.created_at > s.created_at");
  });

  it("does not touch nav_submission when navFailed is not set", () => {
    const where = buildInvoiceListWhere("user-1", {});
    expect(sqlLiteralText((where as { getSQL?: () => unknown }).getSQL?.() ?? where)).not.toContain("nav_submission");
  });
});

// Last in the file: it consumes createId() values, and the mocked id
// sequence above is shared by the tests before it.
describe("createModificationDraft — difference lines", () => {
  it("persists a zero-difference start: reversing line + editable copy per original line", async () => {
    const source = makeInvoice({ id: "inv-orig", invoiceNumber: "INV-2026-001" });
    const original = source.lineItems[0];
    mockSelectQueue = [[], [], [], []];
    mockDb.insert.mockClear();

    await createModificationDraft("user-1", source).catch(() => undefined);

    const insertedRows = mockDb.insert.mock.results
      .map((r) => (r.value as { values: jest.Mock }).values.mock.calls[0]?.[0])
      .find((rows): rows is Record<string, unknown>[] => Array.isArray(rows));
    expect(insertedRows).toHaveLength(2);
    expect(insertedRows![0]).toMatchObject({
      description: original.description,
      quantity: String(-original.quantity),
      unitPrice: String(original.unitPrice),
      vatRate: original.vatRate,
      sortOrder: 0,
    });
    expect(insertedRows![1]).toMatchObject({
      description: original.description,
      quantity: String(original.quantity),
      sortOrder: 1,
    });
  });
});

describe("getInvoiceStats — 'E hónapban kiállítva' means issued, not everything dated this month", () => {
  it("leaves drafts and díjbekérők out of the month's count and total", async () => {
    const month = new Date().toISOString().slice(0, 7);
    const row = (id: string, status: string, documentType = "invoice") => ({
      id,
      userId: "user-1",
      status,
      documentType,
      issueDate: `${month}-05`,
      invoiceNumber: status === "draft" ? "" : `INV-${id}`,
      currency: "HUF",
    });
    const item = (invoiceId: string, unitPrice: number) => ({
      id: `li-${invoiceId}`,
      invoiceId,
      description: "x",
      quantity: 1,
      unitPrice,
      vatRate: 27,
      vatCategory: "normal",
    });

    mockSelectQueue = [
      [{ value: 3 }], // countInvoices
      [row("issued", "unpaid"), row("draft", "draft"), row("dijbekero", "proforma", "proforma")], // month scan
      [item("issued", 100_000), item("draft", 900_000), item("dijbekero", 900_000)], // line items
    ];

    const stats = await getInvoiceStats("user-1");

    expect(stats.count).toBe(3);
    expect(stats.thisMonthCount).toBe(1);
    expect(stats.monthlyTotal).toBe(127_000);
  });
});

describe("legacy AHK VAT category is rejected before a number is assigned", () => {
  it("upsertInvoice throws LegacyVatCategoryError and never allocates a number", async () => {
    mockSelectQueue = [[]];
    const draft = makeInvoice({
      id: "inv-ahk",
      status: "unpaid",
      invoiceNumber: "",
      lineItems: [makeLineItem({ vatCategory: "AHK", vatRate: 0 })],
    });
    await expect(upsertInvoice("user-1", draft)).rejects.toThrow(LegacyVatCategoryError);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("finalizeInvoice returns legacy_vat_category", async () => {
    mockSelectQueue = [
      [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "" })],
      [dbLineItemRow({ invoiceId: "inv-1", vatCategory: "AHK" })],
      [dbInvoiceRow({ id: "inv-1", status: "draft", invoiceNumber: "" })],
      [dbLineItemRow({ invoiceId: "inv-1", vatCategory: "AHK" })],
    ];
    const result = await finalizeInvoice("user-1", "inv-1");
    expect(result).toEqual({ ok: false, reason: "legacy_vat_category" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});

describe("legacy AHK: storno and helyesbítő of an already-issued AHK invoice", () => {
  const ahkSource = () =>
    makeInvoice({
      id: "inv-orig",
      invoiceNumber: "INV-2026-001",
      lineItems: [makeLineItem({ vatCategory: "AHK", vatRate: 0 })],
    });

  it("createStornoInvoice mirrors the AHK lines and does not throw", async () => {
    mockSequenceQueue = [2];
    mockSelectQueue = [
      [],
      [
        dbInvoiceRow({
          id: "storno-inv-id",
          invoiceNumber: "INV-2026-002",
          documentType: "storno",
          status: "sent",
          originalInvoiceId: "inv-orig",
        }),
      ],
      [dbLineItemRow({ id: "storno-line-id", invoiceId: "storno-inv-id", quantity: "-2", vatCategory: "AHK" })],
    ];
    const saved = await createStornoInvoice("user-1", ahkSource());
    expect(saved.documentType).toBe("storno");
    expect(saved.lineItems[0].vatCategory).toBe("AHK");
  });

  it("createModificationDraft saves the draft (re-picking happens at finalize, which returns 422)", async () => {
    mockSelectQueue = [
      [],
      [],
      [
        dbInvoiceRow({
          id: "modify-inv-id",
          invoiceNumber: "",
          documentType: "modify",
          status: "draft",
          modifiesInvoiceId: "inv-orig",
          modificationIndex: 1,
        }),
      ],
      [dbLineItemRow({ id: "modify-line-id", invoiceId: "modify-inv-id", vatCategory: "AHK" })],
    ];
    await expect(createModificationDraft("user-1", ahkSource())).resolves.toBeDefined();
  });

  it("a finalized helyesbítő that still carries AHK is rejected with LegacyVatCategoryError", async () => {
    mockSelectQueue = [[]];
    const modify = makeInvoice({
      id: "mod-1",
      documentType: "modify",
      status: "unpaid",
      invoiceNumber: "",
      lineItems: [makeLineItem({ vatCategory: "AHK", vatRate: 0 })],
    });
    await expect(upsertInvoice("user-1", modify)).rejects.toThrow(LegacyVatCategoryError);
  });
});

describe("EUFAD37/KBAET buyer check runs before a number is allocated", () => {
  const eu = (category: "EUFAD37" | "KBAET", buyer: Record<string, unknown>) =>
    makeInvoice({
      id: "inv-eu",
      status: "unpaid",
      invoiceNumber: "",
      clientTaxNumber: undefined,
      clientEuVatNumber: undefined,
      ...buyer,
      lineItems: [makeLineItem({ vatCategory: category, vatRate: 0 })],
    });

  it.each(["EUFAD37", "KBAET"] as const)("upsertInvoice rejects %s for a buyer without an EU VAT number", async (category) => {
    mockSelectQueue = [[]];
    await expect(upsertInvoice("user-1", eu(category, { clientTaxNumber: "12345678-1-23" }))).rejects.toThrow(
      EuBuyerVatNumberMissingError
    );
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("finalizeInvoice returns eu_buyer_vat_missing", async () => {
    const row = { id: "inv-1", status: "draft", invoiceNumber: "", clientTaxNumber: null, clientEuVatNumber: null };
    mockSelectQueue = [
      [dbInvoiceRow(row)],
      [dbLineItemRow({ invoiceId: "inv-1", vatCategory: "EUFAD37" })],
      [dbInvoiceRow(row)],
      [dbLineItemRow({ invoiceId: "inv-1", vatCategory: "EUFAD37" })],
    ];
    expect(await finalizeInvoice("user-1", "inv-1")).toEqual({ ok: false, reason: "eu_buyer_vat_missing" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});

describe("upsertInvoice — végszámla advance deductions", () => {
  const deduction = {
    advanceInvoiceId: "adv-1",
    advanceInvoiceNumber: "ELO-2026-00001",
    advancePaymentDate: "2026-03-05",
    advanceExchangeRate: 1,
  };
  const finalDraft = () =>
    makeInvoice({
      id: "fin-1",
      invoiceNumber: "",
      status: "draft",
      currency: "HUF",
      lineItems: [
        makeLineItem({ id: "full", quantity: 1, unitPrice: 1000000 }),
        makeLineItem({ id: "ded", quantity: 1, unitPrice: -100000, advanceDeduction: deduction }),
      ],
    });
  const advanceRows = () => [
    [
      dbInvoiceRow({
        id: "adv-1",
        invoiceNumber: "ELO-2026-00001",
        documentType: "advance",
        status: "paid",
        currency: "HUF",
      }),
    ],
    [dbLineItemRow({ id: "al", invoiceId: "adv-1", unitPrice: "100000", quantity: "1" })],
  ];

  beforeEach(() => {
    mockFindDeducted.mockReset();
  });

  it("verifies the deducted advance for the saving user and saves the draft", async () => {
    mockFindDeducted.mockResolvedValue(new Set());
    mockSelectQueue = [
      [], // getInvoiceById(fin-1): not yet saved
      ...advanceRows(), // loadAdvance -> getInvoiceById("adv-1") for the SAME user
      [dbInvoiceRow({ id: "fin-1", invoiceNumber: "", documentType: "invoice", status: "draft" })],
      [dbLineItemRow({ id: "full", invoiceId: "fin-1" })],
    ];
    await upsertInvoice("user-1", finalDraft());
    expect(mockFindDeducted).toHaveBeenCalledWith("user-1", ["adv-1"], "fin-1", expect.anything());
    expect(mockDb.insert).toHaveBeenCalledTimes(2);
  });

  it("runs the double-deduction check inside a transaction that row-locks each advance (FOR UPDATE), so concurrent drafts serialize", async () => {
    const { runInTransaction } = jest.requireMock("@/db/transaction") as { runInTransaction: jest.Mock };
    runInTransaction.mockClear();
    mockFindDeducted.mockResolvedValue(new Set());
    mockLockQueue = [[{ id: "adv-1" }]];
    mockSelectQueue = [
      [],
      ...advanceRows(),
      [dbInvoiceRow({ id: "fin-1", invoiceNumber: "", documentType: "invoice", status: "draft" })],
      [dbLineItemRow({ id: "full", invoiceId: "fin-1" })],
    ];
    await upsertInvoice("user-1", finalDraft());
    expect(runInTransaction).toHaveBeenCalledTimes(1);
    // the advance row lock was taken (its FOR UPDATE read consumed the queued lock result)
    expect(mockLockQueue).toEqual([]);
    // and the conflict query ran on the transaction handle, not the bare client
    expect(mockFindDeducted.mock.calls[0][3]).toBe(mockDb);
  });

  it("refuses a second deduction and writes nothing", async () => {
    mockFindDeducted.mockResolvedValue(new Set(["adv-1"]));
    mockSelectQueue = [[], ...advanceRows()];
    await expect(upsertInvoice("user-1", finalDraft())).rejects.toMatchObject({
      code: "advanceAlreadyDeducted",
    });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("refuses an advance that is not the user's own (not found for this account)", async () => {
    mockFindDeducted.mockResolvedValue(new Set());
    mockSelectQueue = [[], []]; // existing: none; advance lookup scoped to user-2: no row
    await expect(upsertInvoice("user-2", finalDraft())).rejects.toMatchObject({ code: "advanceNotFound" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("does not re-verify an already issued final invoice (mark-paid etc. must keep working)", async () => {
    mockSelectQueue = [
      [dbInvoiceRow({ id: "fin-1", invoiceNumber: "INV-2026-009", documentType: "invoice", status: "unpaid" })],
      [dbLineItemRow({ id: "full", invoiceId: "fin-1" })],
      [dbInvoiceRow({ id: "fin-1", invoiceNumber: "INV-2026-009", documentType: "invoice", status: "paid" })],
      [dbLineItemRow({ id: "full", invoiceId: "fin-1" })],
    ];
    await upsertInvoice("user-1", { ...finalDraft(), invoiceNumber: "INV-2026-009", status: "paid" });
    expect(mockFindDeducted).not.toHaveBeenCalled();
  });

  it("validates a storno / helyesbítő's deduction lines against the original final invoice (never the client)", async () => {
    const dedRow = (id: string) =>
      dbLineItemRow({
        id,
        invoiceId: "orig-1",
        unitPrice: "-100000",
        quantity: "1",
        advanceInvoiceId: "adv-1",
        advanceInvoiceNumber: "ELO-2026-00001",
        advancePaymentDate: "2026-03-05",
        advanceExchangeRate: "1",
      });
    for (const [documentType, link] of [
      ["storno", { originalInvoiceId: "orig-1" }],
      ["modify", { modifiesInvoiceId: "orig-1" }],
    ] as const) {
      mockSelectQueue = [
        [], // existing
        [dbInvoiceRow({ id: "orig-1", invoiceNumber: "INV-2026-009", documentType: "invoice", status: "unpaid" })],
        [dbLineItemRow({ id: "full", invoiceId: "orig-1" }), dedRow("d1")],
        [dbInvoiceRow({ id: "fin-1", invoiceNumber: "", documentType, status: "draft" })],
        [dbLineItemRow({ id: "full", invoiceId: "fin-1" })],
      ];
      await upsertInvoice("user-1", { ...finalDraft(), documentType, ...link });
    }
    expect(mockFindDeducted).not.toHaveBeenCalled();
  });

  it("refuses a forged deduction on a storno/helyesbítő that has no original", async () => {
    mockSelectQueue = [[], []];
    await expect(
      upsertInvoice("user-1", { ...finalDraft(), documentType: "modify", modifiesInvoiceId: "ghost" })
    ).rejects.toMatchObject({ code: "advanceNotDeductible" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("a duplicate of a final invoice drops the deduction lines (they must be re-offered, not copied)", () => {
    const copy = duplicateInvoice(finalDraft());
    expect(copy.lineItems).toHaveLength(1);
    expect(copy.lineItems.some((l) => l.advanceDeduction)).toBe(false);
    });
  });

describe("upsertInvoice — partner auto-save hook", () => {
  const mockAutoSave = autoSavePartnerForInvoice as jest.MockedFunction<typeof autoSavePartnerForInvoice>;

  function queueFinalize() {
    mockSequenceQueue = [3];
    mockSelectQueue = [
      [], // getInvoiceById before: not found
      [
        dbInvoiceRow({ id: "inv-9", status: "unpaid", invoiceNumber: "INV-2026-00003", documentType: "invoice", clientId: null }),
      ],
      [dbLineItemRow({ invoiceId: "inv-9" })],
    ];
  }

  beforeEach(() => {
    mockAutoSave.mockReset();
  });

  it("runs after issuance, attaches the transient result and the linked clientId", async () => {
    queueFinalize();
    mockAutoSave.mockResolvedValue({ action: "created", clientId: "c-77", changed: [] });
    const saved = await upsertInvoice("user-1", makeInvoice({ id: "inv-9", status: "unpaid", invoiceNumber: "" }));
    expect(mockAutoSave).toHaveBeenCalledTimes(1);
    expect(mockAutoSave.mock.calls[0][0]).toBe("user-1");
    expect(saved.invoiceNumber).toBe("INV-2026-00003");
    expect(saved.partnerAutoSave).toEqual({ action: "created", clientId: "c-77", changed: [] });
    expect(saved.clientId).toBe("c-77");
  });

  it("never fails the invoice when auto-save throws; error is logged", async () => {
    queueFinalize();
    mockAutoSave.mockRejectedValue(new Error("db down"));
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const saved = await upsertInvoice("user-1", makeInvoice({ id: "inv-9", status: "unpaid", invoiceNumber: "" }));
    expect(saved.invoiceNumber).toBe("INV-2026-00003");
    expect(saved.partnerAutoSave).toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("does not run for a draft save", async () => {
    mockSelectQueue = [
      [],
      [dbInvoiceRow({ id: "inv-9", status: "draft", invoiceNumber: "" })],
      [dbLineItemRow({ invoiceId: "inv-9" })],
    ];
    await upsertInvoice("user-1", makeInvoice({ id: "inv-9", status: "draft", invoiceNumber: "" }));
    expect(mockAutoSave).not.toHaveBeenCalled();
  });
});
