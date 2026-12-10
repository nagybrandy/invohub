import en from "@/lib/i18n/locales/en";
import { flattenTranslationKeys } from "@/lib/i18n/flatten-keys";
import { DOCUMENT_LOCALE_STRINGS } from "@/lib/invoices/document-locales";
import { resolveVatExemptionReason } from "@/lib/invoices/vat";

const pick = (s: typeof en.invoices) => ({
  document: s.document,
  documentTypes: s.documentTypes,
  status: s.status,
  paymentMethods: s.paymentMethods,
});

describe("de/fr/es document label maps", () => {
  const enFlat = flattenTranslationKeys(pick(en.invoices));
  const enKeys = [...enFlat.keys()].sort();
  for (const locale of ["de", "fr", "es"] as const) {
    it(`${locale} has exactly the same keys as en and no empty strings`, () => {
      const flat = flattenTranslationKeys(pick(DOCUMENT_LOCALE_STRINGS[locale]));
      expect([...flat.keys()].sort()).toEqual(enKeys);
      for (const [k, v] of flat) expect([k, String(v).length > 0]).toEqual([k, true]);
    });
    it(`${locale} keeps interpolation placeholders`, () => {
      const flat = flattenTranslationKeys(pick(DOCUMENT_LOCALE_STRINGS[locale]));
      for (const [k, v] of enFlat) {
        for (const p of String(v).match(/\{\{\w+\}\}/g) ?? []) {
          expect([k, String(flat.get(k)).includes(p)]).toEqual([k, true]);
        }
      }
    });
  }
});

describe("bilingual legal mentions", () => {
  it("prints reverse charge Hungarian first, then the document language", () => {
    expect(resolveVatExemptionReason("FAD", undefined, "de")).toBe(
      "Fordított adózás / Steuerschuldnerschaft des Leistungsempfängers"
    );
    expect(resolveVatExemptionReason("FAD", undefined, "fr")).toBe("Fordított adózás / Autoliquidation");
    expect(resolveVatExemptionReason("FAD", undefined, "es")).toBe("Fordított adózás / Inversión del sujeto pasivo");
  });
  it("prints AAM bilingually and keeps hu/en unchanged", () => {
    expect(resolveVatExemptionReason("AAM", undefined, "de")).toContain("Alanyi adómentes / Steuerbefreit");
    expect(resolveVatExemptionReason("AAM", undefined, "hu")).toBe("Alanyi adómentes");
    expect(resolveVatExemptionReason("AAM")).toBe("Alanyi adómentes");
    expect(resolveVatExemptionReason("AAM", undefined, "en")).toBe("Alanyi adómentes");
  });
  it("lets an explicit reason win", () => {
    expect(resolveVatExemptionReason("FAD", "egyedi", "de")).toBe("egyedi");
  });
});
