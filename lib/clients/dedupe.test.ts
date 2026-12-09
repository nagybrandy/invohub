import { partnerDedupeKey, normalizePartnerText, partnerTaxKey } from "@/lib/clients/dedupe";

describe("partnerDedupeKey", () => {
  it("gives the same tax key for 8-digit and 8-1-2 forms, with or without dashes", () => {
    const a = partnerDedupeKey({ name: "X", taxNumber: "12345678" });
    const b = partnerDedupeKey({ name: "X", taxNumber: "12345678-2-13" });
    const c = partnerDedupeKey({ name: "X", taxNumber: "12345678213" });
    expect(a).toBe("tax:12345678");
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it("ignores a different VAT/county code", () => {
    expect(partnerDedupeKey({ name: "X", taxNumber: "12345678-1-42" })).toBe("tax:12345678");
  });

  it("falls back to the EU VAT number", () => {
    expect(partnerDedupeKey({ name: "X", euVatNumber: "de 123.456-789" })).toBe("eu:DE123456789");
  });

  it("prefers törzsszám over EU VAT", () => {
    expect(partnerDedupeKey({ name: "X", taxNumber: "12345678-2-13", euVatNumber: "DE123" })).toBe("tax:12345678");
  });

  it("builds a name+address key ignoring case, accents, punctuation and u./utca", () => {
    const a = partnerDedupeKey({ name: "Kovács János", zipCode: "1051", city: "Budapest", address: "Fő u. 1." });
    const b = partnerDedupeKey({ name: "KOVACS  JANOS", zipCode: "1051", city: "budapest", address: "Fő utca 1" });
    expect(a).toMatch(/^na:/);
    expect(a).toBe(b);
  });

  it("differs for the same name at another address", () => {
    const a = partnerDedupeKey({ name: "Kovács János", city: "Budapest", address: "Fő u. 1" });
    const b = partnerDedupeKey({ name: "Kovács János", city: "Budapest", address: "Fő u. 2" });
    expect(a).not.toBe(b);
  });

  it("returns null for an empty name", () => {
    expect(partnerDedupeKey({ name: "  " })).toBeNull();
  });

  it("normalizes krt.", () => {
    expect(normalizePartnerText("Bajcsy-Zsilinszky krt. 5.")).toBe(normalizePartnerText("bajcsy zsilinszky korut 5"));
  });

  it("partnerTaxKey is null without a tax id", () => {
    expect(partnerTaxKey({ name: "X" })).toBeNull();
  });
});
