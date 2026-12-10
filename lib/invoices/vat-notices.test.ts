// lib/invoices/vat-notices.test.ts
import { LegacyVatCategoryError } from "@/lib/invoices/errors";
import { vatCategoryHintKey, vatNoticesForLine } from "@/lib/invoices/vat-notices";
import { VAT_CATEGORIES } from "@/lib/invoices/vat";
import en from "@/lib/i18n/locales/en";
import hu from "@/lib/i18n/locales/hu";

const EU_BUYER = { euVatNumber: "DE123456789" };
const DOMESTIC_BUYER = { taxNumber: "12345678-1-23" };
const NO_VAT_BUYER = {};

describe("vatNoticesForLine", () => {
  it("asks for a re-selection on a legacy AHK line", () => {
    expect(vatNoticesForLine("AHK", EU_BUYER)).toEqual(["legacyReselect"]);
  });

  it.each(["EUFAD37", "KBAET"] as const)("%s warns when the buyer has no community VAT number", (category) => {
    expect(vatNoticesForLine(category, DOMESTIC_BUYER)).toEqual(["buyerCommunityVatMissing"]);
    expect(vatNoticesForLine(category, NO_VAT_BUYER)).toEqual(["buyerCommunityVatMissing"]);
    expect(vatNoticesForLine(category, EU_BUYER)).toEqual([]);
  });

  it("has no notice for other categories", () => {
    for (const category of ["normal", "AAM", "TAM", "KBAUK", "FAD", "ATK"] as const) {
      expect(vatNoticesForLine(category, NO_VAT_BUYER)).toEqual([]);
    }
  });
});

describe("vatCategoryHintKey", () => {
  it("has a hu and en hint for every special category", () => {
    for (const category of VAT_CATEGORIES.filter((c) => c !== "normal")) {
      const key = vatCategoryHintKey(category)!;
      const path = key.split(".");
      const get = (o: unknown) => path.reduce<unknown>((acc, p) => (acc as Record<string, unknown>)?.[p], o);
      expect(typeof get(hu)).toBe("string");
      expect(typeof get(en)).toBe("string");
    }
    expect(vatCategoryHintKey("normal")).toBeUndefined();
  });

  it("has hu/en strings for the legacy re-selection and buyer warning notices", () => {
    for (const key of ["legacyReselect", "buyerCommunityVatMissing"]) {
      expect(typeof (hu.invoices.vat as Record<string, unknown>)[key]).toBe("string");
      expect(typeof (en.invoices.vat as Record<string, unknown>)[key]).toBe("string");
    }
    expect((hu.invoices.vat as Record<string, string>).legacyReselect).toContain("KBAET");
    expect((hu.invoices.vat as Record<string, string>).legacyReselect).not.toContain("EUE");
  });

  it("never suggests EUE (not a VatCategory) in any legacy-AHK copy", () => {
    const copies = [
      (hu.invoices.vat as Record<string, string>).legacyReselect,
      (en.invoices.vat as Record<string, string>).legacyReselect,
      (hu.invoices.errors as Record<string, string>).legacyVatCategory,
      (en.invoices.errors as Record<string, string>).legacyVatCategory,
      new LegacyVatCategoryError().message,
    ];
    for (const copy of copies) {
      expect(copy).not.toContain("EUE");
      expect(copy).toContain("KBAET");
    }
  });
});
