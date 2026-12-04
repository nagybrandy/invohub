// lib/assistant/registry.ts
// The ONLY list of things the assistant may do. Slice 2: read tools plus
// draft tools (create/update a DRAFT only). There is deliberately no
// write/confirm tool, and run.ts refuses anything that is not "read" or "draft".
import type { OpenAiToolDefinition } from "@/lib/assistant/openai-client";
import { createInvoiceDraftTool } from "@/lib/assistant/tools/create-invoice-draft";
import { findProductTool } from "@/lib/assistant/tools/find-product";
import { updateInvoiceDraftTool } from "@/lib/assistant/tools/update-invoice-draft";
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
  findProductTool,
  createInvoiceDraftTool,
  updateInvoiceDraftTool,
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
