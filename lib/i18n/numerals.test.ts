import { intlLocale, uiLatinDigitsLocale } from "@/lib/i18n/intl-locale";

describe("api-keys last-used timestamp", () => {
  it("renders with ASCII digits for a fa UI language", () => {
    const out = new Date(Date.UTC(2026, 10, 3, 12, 30)).toLocaleString(uiLatinDigitsLocale("fa"), { timeZone: "UTC" });
    expect(out).toMatch(/2026/);
    expect(out).not.toMatch(/[٠-٩۰-۹]/);
  });
});

describe("intl locale for the UI language", () => {
  it("maps UI languages to BCP-47 tags with Latin digits for ar/fa", () => {
    expect(uiLatinDigitsLocale("ar")).toBe("ar-u-ca-gregory-nu-latn");
    expect(uiLatinDigitsLocale("fa")).toBe("fa-u-ca-gregory-nu-latn");
    expect(uiLatinDigitsLocale("hu")).toBe("hu-HU");
    expect(uiLatinDigitsLocale("en")).toBe("en-GB");
    expect(uiLatinDigitsLocale("es-ES")).toBe("es-ES");
    expect(uiLatinDigitsLocale("ru")).toBe("ru-RU");
    expect(uiLatinDigitsLocale("de")).toBe("de-DE");
    expect(uiLatinDigitsLocale("fr")).toBe("fr-FR");
    expect(uiLatinDigitsLocale(undefined)).toBe("hu-HU");
  });

  it.each(["ar", "fa"])("renders %s dates and amounts with ASCII digits", (lng) => {
    const locale = uiLatinDigitsLocale(lng);
    const date = new Date(Date.UTC(2026, 10, 3, 12));
    const formatted = [
      new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }).format(date),
      new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(1234567.5),
      intlLocale(lng) === locale ? "ok" : "mismatch",
    ].join(" ");
    expect(formatted).toMatch(/2026/);
    expect(formatted).toMatch(/1.?234.?567/);
    expect(formatted).not.toMatch(/[٠-٩۰-۹]/);
  });
});
