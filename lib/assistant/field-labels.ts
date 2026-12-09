// lib/assistant/field-labels.ts
// How a changed field and its enum values are labelled on a card. Labels live
// in the locale files (existing option labels are reused, not duplicated);
// free text (footer text, notes, names, e-mail text) has no entry and is
// rendered verbatim by the caller.
import type { FieldValue } from "@/lib/assistant/cards";

const VALUE_KEYS: Record<string, Record<string, string>> = {
  layout: {
    clean: "settings.pdfScreen.layoutClean",
    band: "settings.pdfScreen.layoutBand",
    frame: "settings.pdfScreen.layoutFrame",
    // A stored "legacy" row now resolves to Letisztult (resolveLiveTemplate).
    legacy: "settings.pdfScreen.layoutClean",
  },
  fontStyle: {
    invohub: "settings.pdfScreen.fontInvohub",
    classic: "settings.pdfScreen.fontClassic",
    round: "settings.pdfScreen.fontRound",
  },
  logoMode: {
    monogram: "settings.pdfScreen.logoMonogram",
    own: "settings.pdfScreen.logoOwn",
    none: "settings.pdfScreen.logoNone",
  },
  logoPosition: {
    left: "settings.pdfScreen.logoLeft",
    right: "settings.pdfScreen.logoRight",
  },
  defaultPaymentMethod: {
    transfer: "invoices.paymentMethods.transfer",
    cash: "invoices.paymentMethods.cash",
    card: "invoices.paymentMethods.card",
    other: "invoices.paymentMethods.other",
  },
  defaultLanguage: {
    hu: "billing.languages.hu",
    en: "billing.languages.en",
    de: "billing.languages.de",
    fr: "billing.languages.fr",
    es: "billing.languages.es",
  },
  partyType: {
    company: "assistant.values.company",
    private_person: "assistant.values.private_person",
  },
};

/** Every translation key this module can point at (a test checks they exist in hu and en). */
export const FIELD_VALUE_KEYS: string[] = Object.values(VALUE_KEYS).flatMap((m) => Object.values(m));

export function fieldLabelKey(field: string): string {
  return `assistant.fields.${field}`;
}

export type ValueLabel = { key: string; options?: Record<string, unknown> } | { raw: string };

/** Resolves a value to a translation key (with options) or to raw text. */
export function valueLabel(field: string, value: FieldValue): ValueLabel | null {
  if (value === null || value === "") return null;
  if (typeof value === "boolean") return { key: value ? "assistant.values.yes" : "assistant.values.no" };
  if (field === "defaultPaymentTermDays" && typeof value === "number") {
    return { key: "assistant.values.days", options: { count: value } };
  }
  const mapped = VALUE_KEYS[field]?.[String(value)];
  if (mapped) return { key: mapped };
  return { raw: String(value) };
}
