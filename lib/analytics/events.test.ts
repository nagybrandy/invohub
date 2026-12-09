/** @jest-environment node */
import { EVENT_CATALOG, EVENT_NAMES, validateEventProps } from "@/lib/analytics/events";

describe("event catalog", () => {
  it("only allows enums, booleans and counts as props (no free text can carry personal data)", () => {
    for (const name of EVENT_NAMES) {
      for (const [key, spec] of Object.entries(EVENT_CATALOG[name])) {
        const ok =
          spec === "boolean" ||
          spec === "count" ||
          (typeof spec === "object" && Array.isArray(spec.oneOf) && spec.oneOf.length > 0);
        if (!ok) throw new Error(`${name}.${key} is not an enum/boolean/count`);
      }
    }
  });

  it("never names a prop after personal or invoice content", () => {
    const banned = /email|name|tax|adoszam|amount|total|price|address|iban|account(Number)?$|text|prompt|query|file/i;
    for (const name of EVENT_NAMES) {
      for (const key of Object.keys(EVENT_CATALOG[name])) {
        expect(`${name}.${key}`).not.toMatch(new RegExp(`\\.(${banned.source})`, "i"));
      }
    }
  });
});

describe("validateEventProps", () => {
  it("accepts allowed values", () => {
    expect(
      validateEventProps("invoice_issued", { source: "assistant", currencyIsHuf: true, lineCount: 3 }),
    ).toEqual({ ok: true, props: { source: "assistant", currencyIsHuf: true, lineCount: 3 } });
  });

  it("rejects unknown keys, so free text cannot slip in", () => {
    expect(validateEventProps("invoice_issued", { buyerName: "Kiss Péter" } as never)).toEqual({
      ok: false,
      error: "invoice_issued.buyerName is not an allowed prop",
    });
  });

  it("rejects a value outside the enum", () => {
    const r = validateEventProps("invoice_issued", { source: "Kiss Péter" } as never);
    expect(r.ok).toBe(false);
  });

  it("rejects non-integer or negative counts", () => {
    expect(validateEventProps("invoice_issued", { lineCount: 1.5 }).ok).toBe(false);
    expect(validateEventProps("invoice_issued", { lineCount: -1 }).ok).toBe(false);
  });

  it("rejects an unknown event name", () => {
    expect(validateEventProps("made_up" as never, {}).ok).toBe(false);
  });

  it("treats missing props as empty", () => {
    expect(validateEventProps("login", undefined)).toEqual({ ok: true, props: {} });
  });
});
