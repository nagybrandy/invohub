// lib/clients/dedupe.ts
// Pure dedupe key for a partner (client row / invoice buyer snapshot).
// Order: törzsszám, then EU VAT, then normalized name + address.
import { parseHungarianTaxNumber } from "@/lib/nav/customer";

export type PartnerKeyInput = {
  name?: string | null;
  taxNumber?: string | null;
  euVatNumber?: string | null;
  zipCode?: string | null;
  city?: string | null;
  address?: string | null;
  country?: string | null;
};

/** Lower-case, diacritics removed, punctuation removed, street types unified. */
export function normalizePartnerText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\bkrt\b\.?/g, "korut")
    .replace(/\bu\b\.?(?=\s|$)/g, "utca")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizePartnerAddress(input: PartnerKeyInput): string {
  return normalizePartnerText([input.zipCode, input.city, input.address, input.country].filter(Boolean).join(" "));
}

/** `tax:<törzsszám>` when a Hungarian adószám is present, else null. */
export function partnerTaxKey(input: PartnerKeyInput): string | null {
  const parsed = parseHungarianTaxNumber(input.taxNumber) ?? parseHungarianTaxNumber(input.euVatNumber);
  return parsed ? `tax:${parsed.taxpayerId}` : null;
}

/** `na:<name>|<address>` key, or null for an empty name. */
export function partnerNameAddressKey(input: PartnerKeyInput): string | null {
  const name = normalizePartnerText(input.name);
  if (!name) return null;
  return `na:${name}|${normalizePartnerAddress(input)}`;
}

export function partnerDedupeKey(input: PartnerKeyInput): string | null {
  if (!normalizePartnerText(input.name)) return null;
  const tax = partnerTaxKey(input);
  if (tax) return tax;
  const eu = (input.euVatNumber ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (eu) return `eu:${eu}`;
  return partnerNameAddressKey(input);
}
