// lib/assistant/registry.ts
// The ONLY list of things the assistant may do. Slice 1 is read-only: there is
// deliberately no draft/write/confirm tool here, and run.ts refuses anything
// that is not level "read" even if one were added by mistake.
import type { OpenAiToolDefinition } from "@/lib/assistant/openai-client";
import { findPartnerTool } from "@/lib/assistant/tools/find-partner";
import { listInvoicesTool } from "@/lib/assistant/tools/list-invoices";
import { lookupCompanyTool } from "@/lib/assistant/tools/lookup-company";
import { unpaidSummaryTool } from "@/lib/assistant/tools/unpaid-summary";
import type { AssistantTool } from "@/lib/assistant/tools/types";

export type { AssistantTool, ToolContext, ToolLevel } from "@/lib/assistant/tools/types";

export const toolRegistry: AssistantTool<any>[] = [
  listInvoicesTool,
  unpaidSummaryTool,
  findPartnerTool,
  lookupCompanyTool,
];

export function getTool(name: string): AssistantTool<any> | undefined {
  return toolRegistry.find((t) => t.name === name);
}

export function openAiToolDefinitions(tools: AssistantTool<any>[] = toolRegistry): OpenAiToolDefinition[] {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}
