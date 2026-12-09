// lib/assistant/tools/look-tools.ts
// get_invoice_look (read), preview_invoice_look (read), update_invoice_look (confirm).
// The invoice look is the saved PDF template. preview writes nothing and
// returns a before/after card; update only PREPARES a pending action (the
// user's click on the card runs `commit`, via lib/assistant/confirm.ts).
// Layout "legacy" and fontScale are not accepted (nobody is moved onto the
// legacy look; fontScale only exists there). The three compliance fields
// (titleText, showCompanyBlock, showClientTaxNumber) affect mandatory invoice
// content, so changing them makes the card high-risk (Áfa tv. 169. §, wording
// is TODO(needs-human-review) in the locale files).
import type { FieldChange, LookPreviewCardData, LookSnapshot, RiskCode } from "@/lib/assistant/cards";
import { preparePending } from "@/lib/assistant/tools/confirm-shared";
import { sha256Hex } from "@/lib/assistant/attachments";
import { getLiveAttachment } from "@/lib/assistant/attachments";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool, CommitResult, ToolContext } from "@/lib/assistant/tools/types";
import { getCompanyLogo } from "@/lib/companies/logo-service";
import { applyPdfTemplateInput } from "@/lib/invoices/pdf-template/defaults";
import { getPdfTemplate, upsertPdfTemplate } from "@/lib/invoices/pdf-template/service";
import type { InvoicePdfTemplate, InvoicePdfTemplateInput } from "@/lib/invoices/pdf-template/types";
import { validatePdfTemplateInput } from "@/lib/invoices/pdf-template/validate";

const SETTINGS_ROUTE = "/settings/pdf";
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Layouts a user can be moved onto through chat. "legacy" is deliberately absent. */
const CHAT_LAYOUTS = ["clean", "band", "frame"] as const;

const LOOK_SPEC = {
  layout: { type: "enum", values: CHAT_LAYOUTS },
  fontStyle: { type: "enum", values: ["invohub", "classic", "round"] },
  logoMode: { type: "enum", values: ["monogram", "own", "none"] },
  logoSize: { type: "enum", values: ["S", "M", "L"] },
  logoPosition: { type: "enum", values: ["left", "right"] },
  accentColor: { type: "string", max: 7, pattern: HEX },
  showBankDetails: { type: "boolean" },
  notesLabel: { type: "string", max: 40 },
  footerText: { type: "string", max: 200 },
  // Compliance fields: allowed, but always a high-risk card.
  titleText: { type: "string", max: 40 },
  showCompanyBlock: { type: "boolean" },
  showClientTaxNumber: { type: "boolean" },
} as const;

const LOOK_JSON_PROPS = {
  layout: { type: "string", enum: [...CHAT_LAYOUTS] },
  fontStyle: { type: "string", enum: ["invohub", "classic", "round"] },
  logoMode: { type: "string", enum: ["monogram", "own", "none"] },
  logoSize: { type: "string", enum: ["S", "M", "L"] },
  logoPosition: { type: "string", enum: ["left", "right"] },
  accentColor: { type: "string", description: "#RGB or #RRGGBB" },
  showBankDetails: { type: "boolean" },
  notesLabel: { type: "string", description: "max 40 chars" },
  footerText: { type: "string", description: "max 200 chars" },
  titleText: { type: "string", description: "Document title, max 40 chars. Mandatory invoice content: the user is warned." },
  showCompanyBlock: { type: "boolean" },
  showClientTaxNumber: { type: "boolean" },
};

type LookInput = Partial<Record<keyof typeof LOOK_SPEC, string | boolean>>;

const FIELD_ORDER = Object.keys(LOOK_SPEC) as (keyof typeof LOOK_SPEC)[];

/** The 13 stored fields, in a fixed order, for the pending-action hash. */
function templateState(t: InvoicePdfTemplate): Record<string, unknown> {
  return {
    titleText: t.titleText,
    accentColor: t.accentColor,
    showCompanyBlock: t.showCompanyBlock,
    showBankDetails: t.showBankDetails,
    showClientTaxNumber: t.showClientTaxNumber,
    footerText: t.footerText,
    notesLabel: t.notesLabel,
    fontScale: t.fontScale,
    layout: t.layout,
    fontStyle: t.fontStyle,
    logoMode: t.logoMode,
    logoSize: t.logoSize,
    logoPosition: t.logoPosition,
  };
}

function diff(stored: InvoicePdfTemplate, value: InvoicePdfTemplateInput): { patch: InvoicePdfTemplateInput; changes: FieldChange[] } {
  const patch: Record<string, unknown> = {};
  const changes: FieldChange[] = [];
  for (const field of FIELD_ORDER) {
    const next = (value as Record<string, unknown>)[field];
    if (next === undefined) continue;
    const prev = (stored as Record<string, unknown>)[field];
    if (next === prev) continue;
    patch[field] = next;
    changes.push({ field, from: prev as FieldChange["from"], to: next as FieldChange["to"] });
  }
  return { patch: patch as InvoicePdfTemplateInput, changes };
}

export function lookRisks(changes: FieldChange[]): RiskCode[] {
  const risks = new Set<RiskCode>();
  for (const c of changes) {
    if (c.field === "titleText" || c.field === "showCompanyBlock") risks.add("complianceLook");
    if (c.field === "showClientTaxNumber") {
      risks.add("complianceLook");
      if (c.to === false) risks.add("clientTaxNumberHidden");
    }
  }
  return [...risks];
}

function snapshotOf(t: InvoicePdfTemplate, logoSource: LookSnapshot["logoSource"], attachmentId?: string): LookSnapshot {
  return {
    layout: t.layout,
    accentColor: t.accentColor,
    fontStyle: t.fontStyle,
    logoMode: t.logoMode,
    logoSize: t.logoSize,
    logoPosition: t.logoPosition,
    logoSource,
    ...(attachmentId ? { attachmentId } : {}),
  };
}

async function validateAgainstStored(raw: LookInput, stored: InvoicePdfTemplate) {
  return validatePdfTemplateInput(raw, stored);
}

// ----------------------------------------------------------------------- get
export const getInvoiceLookTool: AssistantTool<Record<string, never>> = {
  name: "get_invoice_look",
  description: "Read the current invoice PDF look (layout, colour, fonts, logo setting, texts) and whether an own logo is stored.",
  level: "read",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  parse: (raw) => parseStrictObject<Record<string, never>>(raw ?? {}, {}),
  async execute(_input, ctx) {
    const [template, logo] = await Promise.all([getPdfTemplate(ctx.userId), getCompanyLogo(ctx.userId)]);
    return {
      ...templateState(template),
      logo: logo ? { present: true, mime: logo.mime, size: logo.size } : null,
    };
  },
};

// ------------------------------------------------------------------- preview
type PreviewInput = LookInput & { attachmentId?: string };

export const previewInvoiceLookTool: AssistantTool<PreviewInput> = {
  name: "preview_invoice_look",
  description:
    "Show the user a before/after preview card of a proposed invoice look. Writes nothing. Call this before update_invoice_look when the user has not seen a preview. attachmentId previews an uploaded, not yet saved, logo.",
  level: "read",
  parameters: { type: "object", properties: { ...LOOK_JSON_PROPS, attachmentId: { type: "string" } }, additionalProperties: false },
  parse: (raw) => parseStrictObject<PreviewInput>(raw ?? {}, { ...LOOK_SPEC, attachmentId: { type: "string", max: 100 } }),
  async execute(input, ctx) {
    const { attachmentId, ...look } = input;
    const [stored, logo] = await Promise.all([getPdfTemplate(ctx.userId), getCompanyLogo(ctx.userId)]);
    if (attachmentId && !(await getLiveAttachment(attachmentId, ctx.userId))) return { status: "not_found" };
    // An uploaded logo that is previewed is shown "on" the invoice.
    const wanted: LookInput = attachmentId && look.logoMode === undefined ? { ...look, logoMode: "own" } : look;
    const checked = await validateAgainstStored(wanted, stored);
    if (!checked.ok) return { status: "invalid", fields: checked.fields };
    const { patch, changes } = diff(stored, checked.value);
    if (changes.length === 0 && !attachmentId) return { status: "no_change" };
    const after = applyPdfTemplateInput(stored, patch);
    const beforeSource: LookSnapshot["logoSource"] = stored.logoMode === "own" && logo ? "stored" : "none";
    const afterSource: LookSnapshot["logoSource"] =
      after.logoMode !== "own" ? "none" : attachmentId ? "attachment" : logo ? "stored" : "none";
    const card: LookPreviewCardData = {
      type: "lookPreview",
      before: snapshotOf(stored, beforeSource),
      after: snapshotOf(after, afterSource, attachmentId),
      changes,
      proposed: patch as Record<string, unknown>,
    };
    return { status: "preview", changes: changes.map((c) => c.field), card };
  },
};

// -------------------------------------------------------------------- update
export const updateInvoiceLookTool: AssistantTool<LookInput> = {
  name: "update_invoice_look",
  description:
    "Ask to SAVE a changed invoice look (layout, accent colour, fonts, logo placement, texts, document title, company block, buyer tax number). This does NOT save anything: it shows a confirmation card with every old and new value that the user must press. Changing the title, company block or buyer tax number touches mandatory invoice content and is shown with a warning.",
  level: "confirm",
  parameters: { type: "object", properties: LOOK_JSON_PROPS, additionalProperties: false },
  parse: (raw) => parseStrictObject<LookInput>(raw ?? {}, LOOK_SPEC),

  async execute(input, ctx) {
    const [stored, logo] = await Promise.all([getPdfTemplate(ctx.userId), getCompanyLogo(ctx.userId)]);
    const checked = await validateAgainstStored(input, stored);
    if (!checked.ok) return { status: "invalid", fields: checked.fields };
    const { patch, changes } = diff(stored, checked.value);
    if (changes.length === 0) return { status: "no_change" };
    if (patch.logoMode === "own" && !logo) {
      return { status: "needs_info", missing: ["logo"], hint: "No logo is stored. Ask the user to attach one (set_company_logo) first." };
    }
    return preparePending({
      ctx,
      tool: "update_invoice_look",
      input: patch as Record<string, unknown>,
      state: { template: templateState(stored), logoSha256: logo ? sha256Hex(logo.dataUri) : null },
      action: "look",
      summary: { changes, risks: lookRisks(changes) },
    });
  },

  async snapshot(_input, ctx: ToolContext) {
    const [stored, logo] = await Promise.all([getPdfTemplate(ctx.userId), getCompanyLogo(ctx.userId)]);
    return { template: templateState(stored), logoSha256: logo ? sha256Hex(logo.dataUri) : null };
  },

  async commit(input, ctx): Promise<CommitResult> {
    // Validate again against what is stored NOW (the hash already proved it is unchanged).
    const stored = await getPdfTemplate(ctx.userId);
    const checked = await validateAgainstStored(input, stored);
    if (!checked.ok) return { ok: false, code: "invalid" };
    const logo = checked.value.logoMode === "own" ? await getCompanyLogo(ctx.userId) : null;
    if (checked.value.logoMode === "own" && !logo) return { ok: false, code: "logo_missing" };
    await upsertPdfTemplate(ctx.userId, checked.value);
    return { ok: true, summary: { changed: Object.keys(checked.value).length } };
  },
};

export const LOOK_SETTINGS_ROUTE = SETTINGS_ROUTE;
