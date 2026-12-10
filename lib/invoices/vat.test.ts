// lib/invoices/vat.test.ts
import {
  defaultVatExemptionReason,
  isExemptVatCategory,
  isLegacyVatCategory,
  navVatTreatmentFor,
  resolveVatExemptionReason,
  resolveVatRate,
  VAT_CATEGORIES,
  VAT_RATES,
} from "@/lib/invoices/vat";

describe("isExemptVatCategory", () => {
  it("is false only for normal", () => {
    expect(isExemptVatCategory("normal")).toBe(false);
    for (const category of VAT_CATEGORIES.filter((c) => c !== "normal")) {
      expect(isExemptVatCategory(category)).toBe(true);
    }
  });
});

describe("resolveVatRate", () => {
  it("keeps the chosen rate for normal lines", () => {
    expect(resolveVatRate("normal", 27)).toBe(27);
    expect(resolveVatRate("normal", 18)).toBe(18);
    expect(resolveVatRate("normal", 5)).toBe(5);
    expect(resolveVatRate("normal", 0)).toBe(0);
  });

  it("forces 0% for every exemption/reverse-charge category", () => {
    expect(resolveVatRate("AAM", 27)).toBe(0);
    expect(resolveVatRate("FAD", 27)).toBe(0);
    expect(resolveVatRate("ATK", 5)).toBe(0);
  });
});

describe("defaultVatExemptionReason", () => {
  it("returns undefined for normal", () => {
    expect(defaultVatExemptionReason("normal")).toBeUndefined();
  });

  it("returns the NAV-style reason for AAM", () => {
    expect(defaultVatExemptionReason("AAM")).toBe("Alanyi adómentes");
  });

  it("returns the NAV-style reason for FAD", () => {
    expect(defaultVatExemptionReason("FAD")).toBe("Fordított adózás");
  });

  it("defines a reason for every non-normal category", () => {
    for (const category of VAT_CATEGORIES.filter((c) => c !== "normal")) {
      expect(defaultVatExemptionReason(category)).toBeTruthy();
    }
  });
});

describe("resolveVatExemptionReason", () => {
  it("prefers an explicit reason over the default", () => {
    expect(resolveVatExemptionReason("AAM", "Custom reason")).toBe("Custom reason");
  });

  it("falls back to the category default when explicit reason is blank", () => {
    expect(resolveVatExemptionReason("AAM", "   ")).toBe("Alanyi adómentes");
  });

  it("returns undefined for normal with no explicit reason", () => {
    expect(resolveVatExemptionReason("normal")).toBeUndefined();
  });
});

describe("VAT_RATES", () => {
  it("includes the new 18% bracket alongside 0/5/27", () => {
    expect(VAT_RATES).toEqual([0, 5, 18, 27]);
  });
});

describe("NAV exemption codes", () => {
  it("KBAET reason matches the spec wording", () => {
    expect(defaultVatExemptionReason("KBAET")).toMatch(/új közlekedési eszköz nélkül$/);
  });
  it("KBAUK and EUFAD37 exist with reasons", () => {
    expect(VAT_CATEGORIES).toEqual(expect.arrayContaining(["KBAUK", "EUFAD37"]));
    expect(defaultVatExemptionReason("KBAUK")).toMatch(/új közlekedési eszköz/);
    expect(defaultVatExemptionReason("EUFAD37")).toBe("Fordított adózás");
  });
  it("AHK is legacy: not offered, still exempt with a reason (old drafts do not crash)", () => {
    expect(VAT_CATEGORIES).not.toContain("AHK");
    expect(isLegacyVatCategory("AHK")).toBe(true);
    expect(isLegacyVatCategory("KBAET")).toBe(false);
    expect(isExemptVatCategory("AHK")).toBe(true);
    expect(resolveVatRate("AHK", 27)).toBe(0);
    expect(defaultVatExemptionReason("AHK")).toBeTruthy();
  });
  it("maps categories to valid NAV cases", () => {
    expect(navVatTreatmentFor("KBAUK")).toEqual({ kind: "exemption", case: "KBAUK" });
    expect(navVatTreatmentFor("EUFAD37")).toEqual({ kind: "outOfScope", case: "EUFAD37" });
    expect(navVatTreatmentFor("ATK")).toEqual({ kind: "outOfScope", case: "ATK" });
    expect(navVatTreatmentFor("FAD")).toEqual({ kind: "domesticReverseCharge" });
    expect(navVatTreatmentFor("AHK")).toEqual({ kind: "unsupported" });
  });
});

describe("EUFAD37 reverse-charge text per invoice language (Art. 226(11a))", () => {
  it.each([
    [undefined, "Fordított adózás"],
    ["hu", "Fordított adózás"],
    ["en", "Fordított adózás / Reverse charge"],
    ["de", "Fordított adózás / Steuerschuldnerschaft des Leistungsempfängers"],
    ["fr", "Fordított adózás / Autoliquidation"],
    ["es", "Fordított adózás / Inversión del sujeto pasivo"],
  ])("language %s -> %s", (language, expected) => {
    expect(resolveVatExemptionReason("EUFAD37", undefined, language)).toBe(expected);
  });

  it("an explicit reason still wins", () => {
    expect(resolveVatExemptionReason("EUFAD37", "Custom", "en")).toBe("Custom");
  });

  it("does not change other categories", () => {
    expect(resolveVatExemptionReason("AAM", undefined, "en")).toBe("Alanyi adómentes");
  });
});
