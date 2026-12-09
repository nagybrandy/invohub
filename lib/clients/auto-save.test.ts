// Partner auto-save on issue. Mocks @/db and @/db/transaction — no live Postgres.

const mockSelectQueue: unknown[][] = [];
const mockInserts: Record<string, unknown>[] = [];
const mockClientUpdates: Record<string, unknown>[] = [];
const mockInvoiceUpdates: Record<string, unknown>[] = [];

function mockTableName(table: unknown): string {
  const sym = Object.getOwnPropertySymbols(table as object).find((s) => s.toString() === "Symbol(drizzle:Name)");
  return sym ? String((table as Record<symbol, unknown>)[sym]) : "";
}

function mockChain(): Record<string, unknown> {
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "where", "orderBy", "limit"]) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => void) => resolve(mockSelectQueue.shift() ?? []);
  return chain;
}

const mockTx = {
  execute: jest.fn(async () => undefined),
  select: jest.fn(() => mockChain()),
  insert: jest.fn((table: unknown) => ({
    values: jest.fn(async (v: Record<string, unknown>) => {
      if (mockTableName(table) === "client") mockInserts.push(v);
    }),
  })),
  update: jest.fn((table: unknown) => ({
    set: jest.fn((v: Record<string, unknown>) => ({
      where: jest.fn(async () => {
        if (mockTableName(table) === "client") mockClientUpdates.push(v);
        else mockInvoiceUpdates.push(v);
      }),
    })),
  })),
};

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/db/transaction", () => ({
  runInTransaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx)),
}));

import { autoSavePartnerForInvoice, planPartnerAutoSave } from "@/lib/clients/auto-save";
import { partnerDedupeKey } from "@/lib/clients/dedupe";
import type { Invoice } from "@/lib/invoices/types";

function inv(over: Partial<Invoice> = {}): Invoice {
  return {
    id: "inv1",
    invoiceNumber: "INV-1",
    documentType: "invoice",
    clientName: "Acme Kft.",
    clientTaxNumber: "12345678-2-13",
    clientZipCode: "1051",
    clientCity: "Budapest",
    clientAddress: "Fő utca 1",
    clientCountry: "HU",
    issueDate: "2026-12-01",
    dueDate: "2026-12-10",
    status: "sent",
    currency: "HUF",
    lineItems: [],
    createdAt: "",
    updatedAt: "",
    ...over,
  } as Invoice;
}

function row(over: Record<string, unknown> = {}) {
  const base = {
    id: "c1",
    userId: "u1",
    name: "Acme Kft.",
    email: "a@b.hu",
    taxNumber: "12345678-2-13",
    euVatNumber: null,
    address: "Fő utca 1",
    city: "Budapest",
    zipCode: "1051",
    country: "HU",
    partyType: "company",
    dedupeKey: "tax:12345678",
    createdAt: new Date("2026-01-01"),
  };
  return { ...base, ...over };
}

beforeEach(() => {
  mockSelectQueue.length = 0;
  mockInserts.length = 0;
  mockClientUpdates.length = 0;
  mockInvoiceUpdates.length = 0;
  jest.clearAllMocks();
});

describe("planPartnerAutoSave", () => {
  it("creates when nothing matches", () => {
    const plan = planPartnerAutoSave({ invoice: inv(), linked: null, keyed: null, nameRow: null });
    expect(plan.action).toBe("create");
  });

  it("same törzsszám, different VAT/county code, same data → unchanged", () => {
    const plan = planPartnerAutoSave({
      invoice: inv({ clientTaxNumber: "12345678-1-42" }),
      linked: null,
      keyed: row({ taxNumber: "12345678-2-13" }) as never,
      nameRow: null,
    });
    expect(plan.action).toBe("unchanged");
  });

  it("new address → update with changed address; new name → name", () => {
    const a = planPartnerAutoSave({ invoice: inv({ clientAddress: "Kossuth u. 5" }), linked: null, keyed: row() as never, nameRow: null });
    expect(a).toMatchObject({ action: "update", changed: ["address"] });
    const n = planPartnerAutoSave({ invoice: inv({ clientName: "Acme Zrt." }), linked: null, keyed: row() as never, nameRow: null });
    expect(n).toMatchObject({ action: "update", changed: ["name"] });
  });

  it("never blanks saved values from empty invoice fields", () => {
    const plan = planPartnerAutoSave({
      invoice: inv({ clientAddress: "", clientCity: "", clientZipCode: "", clientCountry: "" }),
      linked: null,
      keyed: row() as never,
      nameRow: null,
    });
    expect(plan.action).toBe("unchanged");
  });

  it("private person: same name+address twice → same key; different address → different key", () => {
    const base = { clientTaxNumber: undefined, clientName: "Kovács János" };
    const k1 = partnerDedupeKey({ name: "Kovács János", zipCode: "1051", city: "Budapest", address: "Fő utca 1", country: "HU" });
    const plan = planPartnerAutoSave({
      invoice: inv(base),
      linked: null,
      keyed: row({ taxNumber: null, name: "Kovács János", dedupeKey: k1 }) as never,
      nameRow: null,
    });
    expect(plan.action).toBe("unchanged");
    const other = planPartnerAutoSave({ invoice: inv({ ...base, clientAddress: "Másik utca 9" }), linked: null, keyed: null, nameRow: null });
    expect(other.action).toBe("create");
  });

  it("linked private person with an edited address → linked row updated", () => {
    const linked = row({ taxNumber: null, name: "Kovács János", dedupeKey: "na:x" });
    const plan = planPartnerAutoSave({
      invoice: inv({ clientTaxNumber: undefined, clientName: "Kovács János", clientAddress: "Új utca 7" }),
      linked: linked as never,
      keyed: null,
      nameRow: null,
    });
    expect(plan).toMatchObject({ action: "update", changed: ["address"] });
    expect((plan as { target: { id: string } }).target.id).toBe("c1");
  });

  it("linked company (tax key) vs a private person at the same address → not overwritten, new partner", () => {
    const plan = planPartnerAutoSave({
      invoice: inv({ clientTaxNumber: undefined, clientName: "Kovács János" }),
      linked: row() as never,
      keyed: null,
      nameRow: null,
    });
    expect(plan.action).toBe("create");
  });

  it("linked private person (no tax key) vs a company at the same address → not overwritten", () => {
    const plan = planPartnerAutoSave({
      invoice: inv({ clientName: "Másik Kft." }),
      linked: row({ taxNumber: null, name: "Kovács János", dedupeKey: "na:x" }) as never,
      keyed: null,
      nameRow: null,
    });
    expect(plan.action).toBe("create");
  });

  it("one-sided tax key but same normalized name → still the linked row", () => {
    const plan = planPartnerAutoSave({
      invoice: inv({ clientTaxNumber: undefined, clientAddress: "Új utca 7" }),
      linked: row() as never,
      keyed: null,
      nameRow: null,
    });
    expect(plan).toMatchObject({ action: "update", changed: ["address"] });
  });

  it("linked A but invoice carries B's adószám → A untouched, B created", () => {
    const plan = planPartnerAutoSave({
      invoice: inv({ clientTaxNumber: "87654321-2-13" }),
      linked: row() as never,
      keyed: null,
      nameRow: null,
    });
    expect(plan.action).toBe("create");
  });

  it("name-keyed partner later invoiced with an adószám → same row upgraded", () => {
    const nameRow = row({ taxNumber: null, dedupeKey: "na:acme kft|1051 budapest fo utca 1 hu" });
    const plan = planPartnerAutoSave({ invoice: inv(), linked: null, keyed: null, nameRow: nameRow as never });
    expect(plan).toMatchObject({ action: "update", changed: ["taxNumber"] });
    expect((plan as { patch: Record<string, unknown> }).patch.dedupeKey).toBe("tax:12345678");
  });

  it("upgrades an 8-digit törzsszám to the full form but never replaces a different one", () => {
    const plan = planPartnerAutoSave({ invoice: inv(), linked: null, keyed: row({ taxNumber: "12345678" }) as never, nameRow: null });
    expect(plan).toMatchObject({ action: "update", changed: ["taxNumber"] });
  });

  it("empty name → skipped", () => {
    expect(planPartnerAutoSave({ invoice: inv({ clientName: " " }), linked: null, keyed: null, nameRow: null }).action).toBe("skip");
  });
});

describe("autoSavePartnerForInvoice", () => {
  it("creates one partner and links clientId", async () => {
    mockSelectQueue.push([], []); // keyed, nameRow
    const res = await autoSavePartnerForInvoice("u1", inv());
    expect(res.action).toBe("created");
    expect(mockInserts).toHaveLength(1);
    expect(mockInserts[0]).toMatchObject({ userId: "u1", name: "Acme Kft.", dedupeKey: "tax:12345678" });
    expect(mockInvoiceUpdates).toEqual([expect.objectContaining({ clientId: (res as { clientId: string }).clientId })]);
    expect(mockTx.execute).toHaveBeenCalled(); // advisory lock
  });

  it("updates an existing partner and reports the change", async () => {
    mockSelectQueue.push([row()]);
    const res = await autoSavePartnerForInvoice("u1", inv({ clientAddress: "Kossuth u. 5" }));
    expect(res).toMatchObject({ action: "updated", clientId: "c1", changed: ["address"] });
    expect(mockClientUpdates).toHaveLength(1);
    expect(mockInserts).toHaveLength(0);
  });

  it("unchanged writes nothing to client", async () => {
    mockSelectQueue.push([row()]);
    const res = await autoSavePartnerForInvoice("u1", inv({ clientId: "c1" }));
    expect(res).toEqual({ action: "unchanged", clientId: "c1" });
    expect(mockClientUpdates).toHaveLength(0);
    expect(mockInserts).toHaveLength(0);
  });

  it.each([
    ["proforma", { documentType: "proforma" }],
    ["storno", { documentType: "storno" }],
    ["storno", { originalInvoiceId: "x" }],
    ["modify", { modifiesInvoiceId: "x" }],
    ["no_name", { clientName: "" }],
  ] as const)("skips (%s) without touching the db", async (reason, over) => {
    const res = await autoSavePartnerForInvoice("u1", inv(over as Partial<Invoice>));
    expect(res).toEqual({ action: "skipped", reason });
    expect(mockTx.select).not.toHaveBeenCalled();
  });
});
