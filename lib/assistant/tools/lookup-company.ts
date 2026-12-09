// lib/assistant/tools/lookup-company.ts  (level: read)
// Public company data via the existing lib/company/search.ts (NAV by adószám,
// registry provider by name). Runs in the account's own NAV mode — the
// assistant never picks an environment.
import { getCompanyByUserId } from "@/lib/companies/service";
import { searchHungarianCompanies } from "@/lib/company/search";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";

type Input = { query: string };

export const lookupCompanyTool: AssistantTool<Input> = {
  name: "lookup_company",
  description:
    "Look up a Hungarian company by adószám (8 digits or 8-1-2) or by name. Returns official name and address where available.",
  level: "read",
  parameters: {
    type: "object",
    properties: { query: { type: "string", description: "Adószám or company name (min 3 chars)." } },
    required: ["query"],
    additionalProperties: false,
  },
  parse: (raw) => parseStrictObject<Input>(raw, { query: { type: "string", required: true, min: 3, max: 100 } }),
  async execute(input, ctx) {
    const company = await getCompanyByUserId(ctx.userId);
    const { results, provider } = await searchHungarianCompanies(input.query, company);
    return {
      provider,
      results: results.slice(0, 8).map((r) => ({
        name: r.name,
        taxNumber: r.taxNumber,
        address: r.address,
        city: r.city,
        zipCode: r.zipCode,
        country: r.country,
        source: r.source,
      })),
    };
  },
};
