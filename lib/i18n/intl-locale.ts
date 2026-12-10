// lib/i18n/intl-locale.ts
// BCP-47 tag for formatting numbers/dates in the UI language. Arabic and
// Persian force Latin digits (-u-nu-latn) so amounts, dates, adószám and IBAN
// stay readable and match the invoice documents. Gregorian calendar is forced
// too: fa defaults to Solar Hijri (would print 1405/08/12 on a Hungarian invoice date).
export function uiLatinDigitsLocale(language: string | null | undefined): string {
  const base = (language ?? "hu").toLowerCase().split("-")[0];
  switch (base) {
    case "ar":
      return "ar-u-ca-gregory-nu-latn";
    case "fa":
      return "fa-u-ca-gregory-nu-latn";
    case "es":
      return "es-ES";
    case "ru":
      return "ru-RU";
    case "de":
      return "de-DE";
    case "fr":
      return "fr-FR";
    case "hu":
      return "hu-HU";
    default:
      return language ? "en-GB" : "hu-HU";
  }
}

export const intlLocale = uiLatinDigitsLocale;
