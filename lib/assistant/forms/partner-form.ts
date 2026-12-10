// lib/assistant/forms/partner-form.ts
// The partner form of the assistant (spec 2026-12-07 §2, kind "partner"): build
// the card from create_partner's own input, and ONE pure validator used by the
// card (client) and the submit path (server). The field rules are the invoice
// form's new-buyer rules (validateNewPartnerFields), not a copy. No DB, no React.
import type { PartnerFormCardData, PartnerFormValues } from "@/lib/assistant/cards";
import { COMPANY_NAME, validateNewPartnerFields, type FormError } from "@/lib/assistant/forms/invoice-form";
import { createId } from "@/lib/id";

/** One address; same pattern as create_partner's input check. */
export const PARTNER_EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function validatePartnerForm(values: PartnerFormValues): FormError[] {
  const out: FormError[] = [];
  validateNewPartnerFields(values, "", out);
  const email = values.email?.trim() ?? "";
  if (email) {
    if (email.length > 254) out.push({ path: "email", code: "tooLong" });
    else if (!PARTNER_EMAIL_PATTERN.test(email)) out.push({ path: "email", code: "invalid" });
  }
  return out;
}

export type PartnerFormPrefill = {
  name: string;
  partyType?: "company" | "private_person";
  taxNumber?: string;
  euVatNumber?: string;
  zipCode?: string;
  city?: string;
  address?: string;
  country?: string;
  email?: string;
};

/** Private by default, unless the type is explicit or the facts / the name point to a company. */
export function partnerFormValues(input: PartnerFormPrefill): PartnerFormValues {
  const name = input.name.trim();
  const company = input.partyType ? input.partyType === "company" : Boolean(input.taxNumber || input.euVatNumber) || COMPANY_NAME.test(name);
  return {
    clientType: company ? "company" : "private",
    name,
    ...(input.taxNumber ? { taxNumber: input.taxNumber } : {}),
    ...(input.euVatNumber ? { euVatNumber: input.euVatNumber } : {}),
    ...(input.zipCode ? { zipCode: input.zipCode } : {}),
    ...(input.city ? { city: input.city } : {}),
    ...(input.address ? { address: input.address } : {}),
    country: (input.country ?? "HU").toUpperCase(),
    ...(input.email ? { email: input.email } : {}),
  };
}

/** The form card for a partner whose facts are incomplete. `missing` = the error paths (focus order). */
export function buildPartnerForm(input: PartnerFormPrefill): PartnerFormCardData {
  const values = partnerFormValues(input);
  return { type: "form", kind: "partner", formId: createId(), values, missing: validatePartnerForm(values).map((e) => e.path) };
}

/** The confirm card's summary rows of a partner input (shared by create_partner and the rebuilt card). */
export function partnerSummaryFields(value: PartnerFormPrefill): { field: string; value: string }[] {
  const fields: { field: string; value: string }[] = [{ field: "name", value: value.name }, { field: "partyType", value: value.partyType ?? "private_person" }];
  if (value.taxNumber) fields.push({ field: "taxNumber", value: value.taxNumber });
  if (value.euVatNumber) fields.push({ field: "euVatNumber", value: value.euVatNumber });
  const address = [value.zipCode, value.city, value.address].filter(Boolean).join(" ");
  if (address) fields.push({ field: "address", value: address });
  if (value.email) fields.push({ field: "email", value: value.email });
  return fields;
}

// ---------------------------------------------------------------------------
// Strict shape check for the submit route: unknown keys are refused.
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const optStr = (v: unknown, max: number) => v === undefined || (typeof v === "string" && v.length <= max);
const KEYS = ["clientType", "name", "taxNumber", "euVatNumber", "zipCode", "city", "address", "country", "email"];

export function strictParsePartnerFormValues(raw: unknown): { ok: true; value: PartnerFormValues } | { ok: false } {
  if (!isObj(raw) || !Object.keys(raw).every((k) => KEYS.includes(k))) return { ok: false };
  if (raw.clientType !== "private" && raw.clientType !== "company") return { ok: false };
  if (typeof raw.name !== "string" || raw.name.length > 200) return { ok: false };
  if (!optStr(raw.taxNumber, 50) || !optStr(raw.euVatNumber, 50) || !optStr(raw.zipCode, 50) || !optStr(raw.city, 200) || !optStr(raw.address, 300) || !optStr(raw.email, 300)) {
    return { ok: false };
  }
  if (raw.country !== undefined && !(typeof raw.country === "string" && /^[A-Z]{2}$/.test(raw.country))) return { ok: false };
  return { ok: true, value: raw as unknown as PartnerFormValues };
}
