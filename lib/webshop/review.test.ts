const queue: unknown[] = [];
const calls: { op: string; args: unknown[] }[] = [];
jest.mock("@/db", () => {
  const make = (): unknown =>
    new Proxy(
      {},
      {
        get: (_t, prop: string) => {
          if (prop === "then") {
            return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
              Promise.resolve(queue.shift()).then(res, rej);
          }
          return (...args: unknown[]) => {
            calls.push({ op: prop, args });
            return make();
          };
        },
      },
    );
  return { db: make() };
});

const mockGetInvoice = jest.fn();
const mockFinalize = jest.fn();
const mockMarkPaid = jest.fn();
const mockDeleteDraft = jest.fn();
const mockAutoSubmit = jest.fn();
jest.mock("@/lib/invoices/service", () => ({
  getInvoiceById: (...a: unknown[]) => mockGetInvoice(...a),
  finalizeInvoice: (...a: unknown[]) => mockFinalize(...a),
  markInvoicePaid: (...a: unknown[]) => mockMarkPaid(...a),
  deleteDraftInvoiceById: (...a: unknown[]) => mockDeleteDraft(...a),
}));
jest.mock("@/lib/nav/auto-submit", () => ({
  autoSubmitToNavOnFinalize: (...a: unknown[]) => mockAutoSubmit(...a),
}));

import { discardReviewItem, issueReviewItem, listReview } from "@/lib/webshop/review";

const T = new Date("2026-12-05T10:00:00.000Z");
const link = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  connectionId: "c1",
  userId: "u1",
  externalOrderId: "1241",
  externalOrderNumber: "#1241",
  invoiceId: "inv1",
  state: "draft",
  reasons: [{ code: "euConsumerOss", blocking: false }],
  orderTotal: "23900",
  currency: "HUF",
  paidAt: null,
  createdAt: T,
  updatedAt: T,
  ...over,
});
const invoice = (over: Record<string, unknown> = {}) => ({
  id: "inv1",
  status: "draft",
  invoiceNumber: "",
  clientName: "Kiss Anna",
  clientZipCode: "1111",
  clientCity: "Budapest",
  clientAddress: "Fő u. 1",
  fulfillmentDate: "2026-12-01",
  updatedAt: T.toISOString(),
  lineItems: [],
  ...over,
});

beforeEach(() => {
  queue.length = 0;
  calls.length = 0;
  jest.resetAllMocks();
});

const invRow = (over: Record<string, unknown> = {}) => ({
  id: "inv1",
  status: "draft",
  clientName: "Kiss Anna",
  clientZipCode: "1111",
  clientCity: "Budapest",
  clientAddress: "Fő u. 1",
  fulfillmentDate: "2026-12-01",
  updatedAt: T,
  ...over,
});

describe("listReview", () => {
  it("lists draft links with refreshed reasons, shop name and per-reason counts using ONE invoice query", async () => {
    queue.push([
      { link: link(), connectionName: "Minta Bolt" },
      { link: link({ id: "l2", invoiceId: "inv2", reasons: [{ code: "missingAddress", blocking: true }] }), connectionName: "Minta Bolt" },
    ]);
    queue.push([invRow(), invRow({ id: "inv2", clientZipCode: null })]);
    const out = await listReview("u1", {});
    expect(out.items.map((i) => i.id)).toEqual(["l1", "l2"]);
    expect(out.items[0]).toMatchObject({ shopName: "Minta Bolt", buyerName: "Kiss Anna", blocking: false });
    expect(out.items[1].blocking).toBe(true);
    expect(out.counts).toEqual({ euConsumerOss: 1, missingAddress: 1 });
    expect(mockGetInvoice).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.op === "select")).toHaveLength(3); // drafts, invoices, refund links
  });

  it("lists finalized, refunded links as storno-needed with the invoice number", async () => {
    queue.push([]); // no drafts
    queue.push([{ link: link({ id: "l9", invoiceId: "inv9", state: "finalized", externalOrderNumber: "#1228" }), connectionName: "Minta Bolt" }]);
    queue.push([{ id: "inv9", invoiceNumber: "INV-2026-0139" }]);
    const out = await listReview("u1", {});
    expect(out.items).toEqual([]);
    expect(out.refunds).toEqual([
      { id: "l9", invoiceId: "inv9", shopName: "Minta Bolt", orderNumber: "#1228", invoiceNumber: "INV-2026-0139" },
    ]);
  });

  it("drops a reason the edit resolved", async () => {
    queue.push([{ link: link({ reasons: [{ code: "missingAddress", blocking: true }] }), connectionName: "S" }]);
    queue.push([invRow()]);
    const out = await listReview("u1", {});
    expect(out.items[0].reasons).toEqual([]);
    expect(out.items[0].blocking).toBe(false);
  });

  it("filters by reason code after refreshing", async () => {
    queue.push([
      { link: link(), connectionName: "S" },
      { link: link({ id: "l2", invoiceId: "inv2", reasons: [{ code: "thirdCountry", blocking: false }] }), connectionName: "S" },
    ]);
    queue.push([invRow(), invRow({ id: "inv2" })]);
    const out = await listReview("u1", { reason: "thirdCountry" });
    expect(out.items.map((i) => i.id)).toEqual(["l2"]);
    expect(out.counts).toEqual({ euConsumerOss: 1, thirdCountry: 1 });
  });

  it("reconciles: a finalized invoice marks the link finalized, a missing one discarded; neither is listed", async () => {
    queue.push([
      { link: link({ id: "l1", invoiceId: "inv1" }), connectionName: "S" },
      { link: link({ id: "l2", invoiceId: "inv2" }), connectionName: "S" },
      { link: link({ id: "l3", invoiceId: "inv3" }), connectionName: "S" },
    ]);
    queue.push([invRow({ status: "unpaid" }), invRow({ id: "inv3" })]); // inv2 missing
    queue.push(undefined, undefined);
    const out = await listReview("u1", {});
    expect(out.items.map((i) => i.id)).toEqual(["l3"]);
    const sets = calls.filter((c) => c.op === "set").map((c) => (c.args[0] as { state: string }).state);
    expect(sets.sort()).toEqual(["discarded", "finalized"]);
  });
});

describe("issueReviewItem", () => {
  it("refuses while a blocking reason remains and never finalizes", async () => {
    queue.push([link({ reasons: [{ code: "unsupportedOrder", blocking: true }] })]);
    mockGetInvoice.mockResolvedValue(invoice());
    expect(await issueReviewItem("u1", "l1")).toEqual({ ok: false, reason: "blocking" });
    expect(mockFinalize).not.toHaveBeenCalled();
  });

  it("issues when a non-blocking negativeLine is the only reason", async () => {
    queue.push([link({ reasons: [{ code: "negativeLine", blocking: false, lineIndex: 1 }] })]);
    queue.push(undefined);
    mockGetInvoice.mockResolvedValue(invoice());
    mockFinalize.mockResolvedValue({ ok: true, invoice: invoice({ status: "unpaid", invoiceNumber: "INV-2" }) });
    expect(await issueReviewItem("u1", "l1")).toMatchObject({ ok: true });
    expect(mockFinalize).toHaveBeenCalledWith("u1", "inv1");
  });

  it("finalizes through the normal path, submits to NAV under its own gating, marks paid and updates the link", async () => {
    queue.push([link({ paidAt: T })]);
    queue.push(undefined);
    const before = invoice();
    const after = invoice({ status: "unpaid", invoiceNumber: "INV-1" });
    mockGetInvoice.mockResolvedValue(before);
    mockFinalize.mockResolvedValue({ ok: true, invoice: after });
    mockMarkPaid.mockResolvedValue({ ...after, status: "paid" });
    const out = await issueReviewItem("u1", "l1");
    expect(mockFinalize).toHaveBeenCalledWith("u1", "inv1");
    expect(mockAutoSubmit).toHaveBeenCalledWith("u1", before, after);
    expect(mockMarkPaid).toHaveBeenCalledWith("u1", "inv1", { paidAt: T.toISOString() });
    expect(out).toMatchObject({ ok: true });
    const set = calls.find((c) => c.op === "set")?.args[0] as Record<string, unknown>;
    expect(set).toMatchObject({ state: "finalized" });
  });

  it("writes the link as finalized BEFORE NAV submit and mark-paid", async () => {
    queue.push([link({ paidAt: T })]);
    queue.push(undefined);
    const order: string[] = [];
    mockGetInvoice.mockResolvedValue(invoice());
    mockFinalize.mockResolvedValue({ ok: true, invoice: invoice({ status: "unpaid" }) });
    mockAutoSubmit.mockImplementation(async () => void order.push(calls.some((c) => c.op === "set") ? "set-then-nav" : "nav-first"));
    mockMarkPaid.mockImplementation(async () => void order.push(calls.some((c) => c.op === "set") ? "set-then-paid" : "paid-first"));
    await issueReviewItem("u1", "l1");
    expect(order).toEqual(["set-then-nav", "set-then-paid"]);
  });

  it("a mark-paid failure keeps the link finalized and flags paidMarkFailed", async () => {
    queue.push([link({ paidAt: T })]);
    queue.push(undefined);
    mockGetInvoice.mockResolvedValue(invoice());
    mockFinalize.mockResolvedValue({ ok: true, invoice: invoice({ status: "unpaid" }) });
    mockMarkPaid.mockRejectedValue(new Error("db"));
    const out = await issueReviewItem("u1", "l1");
    expect(out).toEqual({ ok: true, invoiceId: "inv1", paidMarkFailed: true });
    const set = calls.find((c) => c.op === "set")?.args[0] as Record<string, unknown>;
    expect(set).toMatchObject({ state: "finalized" });
  });

  it("already finalized in the composer: not_draft + invoice no longer a draft -> link finalized, success", async () => {
    queue.push([link()]);
    queue.push(undefined);
    mockGetInvoice
      .mockResolvedValueOnce(invoice()) // initial read
      .mockResolvedValueOnce(invoice({ status: "unpaid", invoiceNumber: "INV-1" })); // re-read
    mockFinalize.mockResolvedValue({ ok: false, reason: "not_draft" });
    const out = await issueReviewItem("u1", "l1");
    expect(out).toMatchObject({ ok: true, invoiceId: "inv1" });
    const set = calls.find((c) => c.op === "set")?.args[0] as Record<string, unknown>;
    expect(set).toMatchObject({ state: "finalized" });
    expect(mockAutoSubmit).not.toHaveBeenCalled();
  });

  it("does not mark paid when the order was unpaid", async () => {
    queue.push([link()]);
    queue.push(undefined);
    mockGetInvoice.mockResolvedValue(invoice());
    mockFinalize.mockResolvedValue({ ok: true, invoice: invoice({ status: "unpaid" }) });
    await issueReviewItem("u1", "l1");
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  it("keeps the draft and reports why finalize failed", async () => {
    queue.push([link()]);
    mockGetInvoice.mockResolvedValue(invoice());
    mockFinalize.mockResolvedValue({ ok: false, reason: "company_profile_incomplete", missingFields: ["taxNumber"] });
    expect(await issueReviewItem("u1", "l1")).toEqual({ ok: false, reason: "company_profile_incomplete" });
    expect(calls.some((c) => c.op === "set")).toBe(false);
  });

  it("is not_found for a missing or non-draft link", async () => {
    queue.push([]);
    expect(await issueReviewItem("u1", "nope")).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("discardReviewItem", () => {
  it("deletes the draft invoice and marks the link discarded", async () => {
    queue.push([link()]);
    queue.push(undefined);
    mockDeleteDraft.mockResolvedValue("deleted");
    expect(await discardReviewItem("u1", "l1")).toEqual({ ok: true });
    expect(mockDeleteDraft).toHaveBeenCalledWith("u1", "inv1");
    const set = calls.find((c) => c.op === "set")?.args[0] as Record<string, unknown>;
    expect(set).toMatchObject({ state: "discarded" });
  });

  it("does not discard when the invoice is no longer a draft", async () => {
    queue.push([link()]);
    mockDeleteDraft.mockResolvedValue("not_draft");
    expect(await discardReviewItem("u1", "l1")).toEqual({ ok: false, reason: "not_draft" });
    expect(calls.some((c) => c.op === "set")).toBe(false);
  });

  it("is not_found for an unknown link", async () => {
    queue.push([]);
    expect(await discardReviewItem("u1", "x")).toEqual({ ok: false, reason: "not_found" });
  });
});
