import { parseCreateInput, parseMissedInput, parseUpdateInput, validateSchedule, validateSourceInvoice } from "@/lib/recurring/validate";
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

describe("parseMissedInput", () => {
  const ok = { periodDates: ["2027-01-15"], action: "create" };
  it("accepts 1-24 unique ISO dates and a known action", () => {
    expect(parseMissedInput(ok)).toEqual({ ok: true, value: ok });
    const many = Array.from({ length: 24 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);
    expect(parseMissedInput({ periodDates: many, action: "dismiss" }).ok).toBe(true);
  });
  it.each([
    ["not an object", null],
    ["empty list", { ...ok, periodDates: [] }],
    ["25 dates", { ...ok, periodDates: Array.from({ length: 25 }, (_, i) => `2027-02-${String((i % 28) + 1).padStart(2, "0")}-${i}`) }],
    ["duplicate", { ...ok, periodDates: ["2027-01-15", "2027-01-15"] }],
    ["bad date", { ...ok, periodDates: ["2027-02-30"] }],
    ["non-string date", { ...ok, periodDates: [20270115] }],
    ["bad action", { ...ok, action: "delete" }],
    ["missing action", { periodDates: ["2027-01-15"] }],
    ["dates not an array", { ...ok, periodDates: "2027-01-15" }],
  ])("rejects %s", (_n, body) => {
    expect(parseMissedInput(body)).toEqual({ ok: false, code: "invalid_input" });
  });
});
