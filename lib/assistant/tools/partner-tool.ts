// lib/assistant/tools/partner-tool.ts
// create_partner (confirm): save a NEW partner (client). Execute checks for
// duplicates and, when a tax number is given, looks the company up in the public
// registry through the SERVER (the account's own NAV mode, like lookup_company)
// and compares the name; the result is shown on the card as `registry`, which
// the model cannot set. Commit repeats the duplicate check and enforces the
// same access rule as POST /api/clients (requireAccountantAccess).
import type { ConfirmCardData } from "@/lib/assistant/cards";
import { FORM_SHOWN_HINT } from "@/lib/assistant/forms/build-invoice-form";
import { buildPartnerForm, PARTNER_EMAIL_PATTERN, partnerFormValues } from "@/lib/assistant/forms/partner-form";
import { preparePending } from "@/lib/assistant/tools/confirm-shared";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool, CommitResult, ToolContext } from "@/lib/assistant/tools/types";
import { createClient, findClientByName, findClientByTaxNumber, type ClientInput } from "@/lib/clients/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { searchHungarianCompanies } from "@/lib/company/search";
import { canManageClients } from "@/lib/user-roles";

type Input = {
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

const SPEC = {
  name: { type: "string", required: true, min: 2, max: 200 },
  partyType: { type: "enum", values: ["company", "private_person"] },
  taxNumber: { type: "string", max: 13, pattern: /^\d{8}(-\d-\d{2})?$/ },
  euVatNumber: { type: "string", max: 14, pattern: /^[A-Z]{2}[A-Z0-9]{2,12}$/ },
  zipCode: { type: "string", max: 20 },
  city: { type: "string", max: 100 },
  address: { type: "string", max: 200 },
  country: { type: "string", max: 2, pattern: /^[A-Za-z]{2}$/ },
  email: { type: "string", max: 254, pattern: PARTNER_EMAIL_PATTERN },
} as const;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

async function duplicateStatus(ctx: ToolContext, input: Input) {
  const byTax = input.taxNumber ? await findClientByTaxNumber(ctx.userId, input.taxNumber) : null;
  const byName = await findClientByName(ctx.userId, input.name);
  return { byTax, byName };
}

async function registryCheck(ctx: ToolContext, taxNumber: string, name: string): Promise<NonNullable<ConfirmCardData["summary"]["registry"]>> {
  try {
    const company = await getCompanyByUserId(ctx.userId);
    const { results } = await searchHungarianCompanies(taxNumber, company);
    const official = results[0]?.name;
    if (!official) return { status: "unavailable" };
    const a = norm(official);
    const b = norm(name);
    return a === b || a.includes(b) || b.includes(a) ? { status: "match" } : { status: "mismatch", officialName: official };
  } catch {
    return { status: "unavailable" };
  }
}

export const createPartnerTool: AssistantTool<Input> = {
  name: "create_partner",
  description:
    "Ask to create a NEW partner (client). Give name and, if the user provided them, tax number, address, e-mail. Call it with whatever is known: if facts are missing the tool answers needs_info and the user sees a form (reply with one short sentence, do not list the fields). This does NOT create anything: it shows a confirmation card (with a registry check when a tax number is given). If the partner already exists you are told so.",
  level: "confirm",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string" },
      partyType: { type: "string", enum: ["company", "private_person"] },
      taxNumber: { type: "string", description: "8 digits or 8-1-2; not for private persons." },
      euVatNumber: { type: "string" },
      zipCode: { type: "string" },
      city: { type: "string" },
      address: { type: "string" },
      country: { type: "string", description: "2-letter code, default HU" },
      email: { type: "string", description: "One address." },
    },
    required: ["name"],
    additionalProperties: false,
  },
  parse: (raw) => {
    const parsed = parseStrictObject<Input>(raw, SPEC as never);
    if (parsed.ok && parsed.value.partyType === "private_person" && parsed.value.taxNumber) {
      return { ok: false, error: "taxNumber is not allowed for a private person." };
    }
    return parsed;
  },

  async execute(input, ctx) {
    if (!canManageClients(ctx.role ?? "entrepreneur")) return { status: "not_allowed", hint: "This account cannot manage partners." };
    const formValues = partnerFormValues(input);
    const value: Input = { ...input, partyType: formValues.clientType === "company" ? "company" : "private_person", country: formValues.country };
    const { byTax, byName } = await duplicateStatus(ctx, value);
    const existing = byTax ?? byName;
    if (existing) return { status: "already_exists", partner: { id: existing.id, name: existing.name } };

    // Facts missing (same rules as the invoice form's new buyer): the server shows a form
    // prefilled from the input instead of a confirm card. Nothing is prepared or created.
    const card = buildPartnerForm(input);
    if (card.missing.length > 0) return { status: "needs_info", form: "shown", hint: FORM_SHOWN_HINT, card };

    const registry = value.taxNumber ? await registryCheck(ctx, value.taxNumber, value.name) : undefined;
    const fields: { field: string; value: string }[] = [{ field: "name", value: value.name }, { field: "partyType", value: value.partyType! }];
    if (value.taxNumber) fields.push({ field: "taxNumber", value: value.taxNumber });
    if (value.euVatNumber) fields.push({ field: "euVatNumber", value: value.euVatNumber });
    const address = [value.zipCode, value.city, value.address].filter(Boolean).join(" ");
    if (address) fields.push({ field: "address", value: address });
    if (value.email) fields.push({ field: "email", value: value.email });

    return preparePending({
      ctx,
      tool: "create_partner",
      input: value as unknown as Record<string, unknown>,
      state: { duplicateByTaxNumber: false, duplicateByName: false },
      action: "partner",
      summary: { fields, ...(registry && registry.status !== "unavailable" ? { registry } : {}) },
    });
  },

  async snapshot(input, ctx) {
    const { byTax, byName } = await duplicateStatus(ctx, input);
    return { duplicateByTaxNumber: !!byTax, duplicateByName: !!byName };
  },

  async commit(input, ctx): Promise<CommitResult> {
    if (!canManageClients(ctx.role ?? "entrepreneur")) return { ok: false, code: "forbidden" };
    const { byTax, byName } = await duplicateStatus(ctx, input);
    if (byTax || byName) return { ok: false, code: "already_exists" };
    const created = await createClient(ctx.userId, input as ClientInput);
    return { ok: true, summary: { partnerId: created.id, name: created.name } };
  },
};
