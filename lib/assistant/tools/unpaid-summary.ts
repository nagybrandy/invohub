// lib/assistant/tools/unpaid-summary.ts  (level: read)
import { getDashboardSummaryFromDb } from "@/lib/dashboard/summary";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";

export const unpaidSummaryTool: AssistantTool<Record<string, never>> = {
  name: "unpaid_summary",
  description: "Total outstanding (kintlévőség) and overdue amounts, with the overdue invoice count. HUF.",
  level: "read",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  parse: (raw) => parseStrictObject<Record<string, never>>(raw ?? {}, {}),
  async execute(_input, ctx) {
    const s = await getDashboardSummaryFromDb(ctx.userId);
    return {
      outstanding: s.outstanding,
      overdue: s.overdueTotal,
      overdueCount: s.overdueCount,
      oldestOverdueDays: s.oldestOverdueDays,
      currency: "HUF",
    };
  },
};
