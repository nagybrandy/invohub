// lib/assistant/tools/find-partner.ts  (level: read)
// Accent-insensitive search among the ACCOUNT'S OWN saved partners.
import { listClients } from "@/lib/clients/service";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";

type Input = { query: string };

const MAX_RESULTS = 8;

export function fold(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export const findPartnerTool: AssistantTool<Input> = {
  name: "find_partner",
  description:
    "Find one of the user's saved partners (clients) by name or tax number fragment. Accent-insensitive. Returns at most 8.",
  level: "read",
  parameters: {
    type: "object",
    properties: { query: { type: "string", description: "Partner name or adószám fragment." } },
    required: ["query"],
    additionalProperties: false,
  },
  parse: (raw) => parseStrictObject<Input>(raw, { query: { type: "string", required: true, max: 100 } }),
  async execute(input, ctx) {
    const q = fold(input.query);
    const digits = input.query.replace(/\D/g, "");
    const clients = await listClients(ctx.userId);
    const matches = clients.filter(
      (c) => fold(c.name).includes(q) || (digits.length >= 4 && (c.taxNumber ?? "").replace(/\D/g, "").includes(digits)),
    );
    return {
      partners: matches.slice(0, MAX_RESULTS).map((c) => ({
        id: c.id,
        name: c.name,
        taxNumber: c.taxNumber,
        city: c.city,
        email: c.email,
      })),
      truncated: matches.length > MAX_RESULTS,
    };
  },
};
