// lib/assistant/tools/find-product.ts  (level: read)
// The account's own saved products/services (name, price, VAT rate). Several
// matches also produce a ChoiceCard so the user, not the model, picks.
import type { ChoiceCardData } from "@/lib/assistant/cards";
import { matchByName } from "@/lib/assistant/tools/match";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";
import { listProducts } from "@/lib/products/service";

type Input = { query: string };
const MAX_RESULTS = 8;

export const findProductTool: AssistantTool<Input> = {
  name: "find_product",
  description:
    "Find one of the user's saved products/services by name (accent-insensitive). Returns name, net unit price, VAT rate, unit. Use these values for invoice lines instead of inventing them.",
  level: "read",
  parameters: {
    type: "object",
    properties: { query: { type: "string" } },
    required: ["query"],
    additionalProperties: false,
  },
  parse: (raw) => parseStrictObject<Input>(raw, { query: { type: "string", required: true, max: 100 } }),
  async execute(input, ctx) {
    const matches = matchByName(await listProducts(ctx.userId), input.query).slice(0, MAX_RESULTS);
    const products = matches.map((p) => ({
      id: p.id,
      name: p.name,
      unitPrice: p.unitPrice,
      vatRate: p.vatRate,
      unit: p.unit,
      currency: p.currency,
    }));
    if (products.length < 2) return { products };
    const card: ChoiceCardData = {
      type: "choice",
      kind: "product",
      options: matches.map((p) => ({ id: p.id, label: p.name, detail: `${p.unitPrice} ${p.currency ?? ""}`.trim() })),
    };
    return { products, hint: "Several products match. Ask the user which one; the buttons are shown to them.", card };
  },
};
