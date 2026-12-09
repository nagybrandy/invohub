// lib/assistant/registry.ts
// The ONLY list of things the assistant may do. Slice 3: read tools, draft
// tools (create/update a DRAFT only) and confirm tools that only PREPARE an
// action (a pending action + confirm card; the user's click runs it via
// lib/assistant/confirm.ts). There is no direct "write" level, and run.ts
// refuses anything that is not read, draft or confirm.
import type { OpenAiToolDefinition } from "@/lib/assistant/openai-client";
import {
  createReceiptTool,
  issueInvoiceTool,
  markInvoicePaidTool,
  sendInvoiceEmailTool,
  stornoInvoiceTool,
} from "@/lib/assistant/tools/confirm-tools";
import { getInvoiceTool } from "@/lib/assistant/tools/get-invoice";
import { removeCompanyLogoTool, setCompanyLogoTool } from "@/lib/assistant/tools/logo-tools";
import { getInvoiceLookTool, previewInvoiceLookTool, updateInvoiceLookTool } from "@/lib/assistant/tools/look-tools";
import { createPartnerTool } from "@/lib/assistant/tools/partner-tool";
import { getRemindersTool, updateRemindersTool } from "@/lib/assistant/tools/reminder-tool";
import { openSettingsPageTool, requestSecureUpdateTool } from "@/lib/assistant/tools/secure-tools";
import { getBillingDefaultsTool, getCompanySettingsTool, updateBillingDefaultsTool, updateCompanySettingsTool } from "@/lib/assistant/tools/settings-tools";
import { updateEmailTemplateTool } from "@/lib/assistant/tools/email-template-tool";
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
  getInvoiceTool,
  issueInvoiceTool,
  sendInvoiceEmailTool,
  stornoInvoiceTool,
  markInvoicePaidTool,
  createReceiptTool,
  // Slice 4: appearance, settings, logo, partners, e-mail templates, reminders.
  getInvoiceLookTool,
  previewInvoiceLookTool,
  updateInvoiceLookTool,
  setCompanyLogoTool,
  removeCompanyLogoTool,
  getBillingDefaultsTool,
  updateBillingDefaultsTool,
  getCompanySettingsTool,
  updateCompanySettingsTool,
  getRemindersTool,
  updateRemindersTool,
  createPartnerTool,
  updateEmailTemplateTool,
  // Secrets and hand-offs: no values ever pass through the model.
  requestSecureUpdateTool,
  openSettingsPageTool,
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
