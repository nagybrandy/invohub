import { parseCreateInput, parseUpdateInput, validateSchedule, validateSourceInvoice } from "@/lib/recurring/validate";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const TODAY = "2027-01-10";
const ok = { sourceInvoiceId: "inv-1", frequency: "monthly", startDate: "2027-02-01" };

describe("parseCreateInput", () => {
  it("accepts a minimal valid body (startDate optional)", () => {
    expect(parseCreateInput({ sourceInvoiceId: "inv-1", frequency: "monthly" }, TODAY).ok).toBe(true);
    expect(parseCreateInput(ok, TODAY).ok).toBe(true);
  });
  it.each([
    [{ ...ok, frequency: "weekly" }, "invalidFrequency"],
    [{ ...ok, startDate: "2027-13-01" }, "invalidStartDate"],
    [{ ...ok, startDate: "2027-01-09" }, "startInPast"],
    [{ ...ok, endDate: "2027-01-31" }, "endBeforeStart"],
    [{ ...ok, endDate: "2027-12-31", maxOccurrences: 3 }, "endAndCount"],
    [{ ...ok, maxOccurrences: 0 }, "invalidMaxOccurrences"],
    [{ ...ok, paymentTermDays: -1 }, "invalidPaymentTerm"],
    [{ ...ok, paymentMethod: "bitcoin" }, "invalidPaymentMethod"],
    [{ frequency: "monthly" }, "invalidBody"],
    [null, "invalidBody"],
  ])("rejects %j", (body, code) => {
    expect(parseCreateInput(body, TODAY)).toEqual({ ok: false, code });
  });
});

describe("parseUpdateInput", () => {
  it("accepts pause / resume and nullable end fields", () => {
    expect(parseUpdateInput({ status: "paused" })).toEqual({ ok: true, value: { status: "paused" } });
    expect(parseUpdateInput({ endDate: null, maxOccurrences: 5 }).ok).toBe(true);
  });
  it("rejects bad values", () => {
    expect(parseUpdateInput({ status: "finished" })).toEqual({ ok: false, code: "invalidStatus" });
    expect(parseUpdateInput({ language: "xx" })).toEqual({ ok: false, code: "invalidLanguage" });
    expect(parseUpdateInput({ startDate: "nope" })).toEqual({ ok: false, code: "invalidStartDate" });
  });
});

describe("notes cap", () => {
  it("accepts 2000 characters and rejects more with 422 notesTooLong", () => {
    expect(parseUpdateInput({ notes: "a".repeat(2000) }).ok).toBe(true);
    expect(parseUpdateInput({ notes: "a".repeat(2001) })).toEqual({ ok: false, code: "notesTooLong" });
  });
});

describe("validateSchedule", () => {
  it("end date XOR count", () => {
    expect(validateSchedule({ frequency: "monthly", startDate: "2027-01-01", endDate: "2027-05-01", maxOccurrences: 2 })).toBe("endAndCount");
    expect(validateSchedule({ frequency: "monthly", startDate: "2027-01-01", endDate: null, maxOccurrences: null })).toBeNull();
  });
});

describe("validateSourceInvoice", () => {
  it("accepts a normal invoice with a linked partner", () => {
    expect(validateSourceInvoice(makeInvoice({ clientId: "c1" }))).toBeNull();
    expect(validateSourceInvoice(makeInvoice({ clientId: "c1", status: "draft" }))).toBeNull();
  });
  it.each(["storno", "modify", "advance", "proforma"] as const)("rejects %s documents", (documentType) => {
    expect(validateSourceInvoice(makeInvoice({ clientId: "c1", documentType }))).toBe("sourceNotAllowed");
  });
  it("rejects cancelled sources and sources without a partner", () => {
    expect(validateSourceInvoice(makeInvoice({ clientId: "c1", status: "cancelled" }))).toBe("sourceNotAllowed");
    expect(validateSourceInvoice(makeInvoice())).toBe("partnerRequired");
  });
});
