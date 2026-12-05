// lib/assistant/tools/logo-tools.ts
// set_company_logo / remove_company_logo (confirm). The model never sees file
// bytes, names or a data URI: set_company_logo takes only the id of an upload
// the USER staged through POST /api/assistant/attachment (validated there by
// the same validator as the settings upload). Execute only prepares; commit
// re-validates the stored bytes (defence in depth) and runs the existing
// logo service.
import type { FieldChange } from "@/lib/assistant/cards";
import { consumeAttachment, getLiveAttachment, sha256Hex } from "@/lib/assistant/attachments";
import { preparePending } from "@/lib/assistant/tools/confirm-shared";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool, CommitResult } from "@/lib/assistant/tools/types";
import { clearCompanyLogo, getCompanyLogo, setCompanyLogo } from "@/lib/companies/logo-service";
import { validateLogoUpload } from "@/lib/companies/logo-validation";
import { getCompanyByUserId } from "@/lib/companies/service";
import { getPdfTemplate, upsertPdfTemplate } from "@/lib/invoices/pdf-template/service";

type SetInput = { attachmentId: string; useOnInvoice?: boolean };

export const setCompanyLogoTool: AssistantTool<SetInput> = {
  name: "set_company_logo",
  description:
    "Ask to store an uploaded logo (the user attached it in the chat; its id is in the [attachment …] line) as the invoice logo. This does NOT save anything: it shows a confirmation card the user must press.",
  level: "confirm",
  parameters: {
    type: "object",
    properties: {
      attachmentId: { type: "string", description: "The id from the [attachment id=… ] line." },
      useOnInvoice: { type: "boolean", description: "Also show the logo on invoices (default true)." },
    },
    required: ["attachmentId"],
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<SetInput>(raw, { attachmentId: { type: "string", required: true, max: 100 }, useOnInvoice: { type: "boolean" } }),

  async execute({ attachmentId, useOnInvoice = true }, ctx) {
    const att = await getLiveAttachment(attachmentId, ctx.userId);
    if (!att) return { status: "not_found" };
    const company = await getCompanyByUserId(ctx.userId);
    if (!company) {
      return { status: "needs_info", missing: ["company"], settingsRoute: "/settings/company", hint: "Save the company profile first." };
    }
    const [current, template] = await Promise.all([getCompanyLogo(ctx.userId), getPdfTemplate(ctx.userId)]);
    const changes: FieldChange[] =
      useOnInvoice && template.logoMode !== "own" ? [{ field: "logoMode", from: template.logoMode, to: "own" }] : [];
    return preparePending({
      ctx,
      tool: "set_company_logo",
      // The audit log keeps exactly this: no data URI.
      input: { attachmentId, useOnInvoice },
      state: {
        attachmentSha256: att.sha256,
        mime: att.mime,
        size: att.size,
        currentLogoSha256: current ? sha256Hex(current.dataUri) : null,
        logoMode: template.logoMode,
      },
      action: "logo",
      summary: { attachment: { id: att.id, mime: att.mime, size: att.size, svg: att.mime === "image/svg+xml" }, changes },
    });
  },

  async snapshot({ attachmentId }, ctx) {
    const att = await getLiveAttachment(attachmentId, ctx.userId);
    if (!att) return null;
    const [current, template] = await Promise.all([getCompanyLogo(ctx.userId), getPdfTemplate(ctx.userId)]);
    return {
      attachmentSha256: att.sha256,
      mime: att.mime,
      size: att.size,
      currentLogoSha256: current ? sha256Hex(current.dataUri) : null,
      logoMode: template.logoMode,
    };
  },

  async commit({ attachmentId, useOnInvoice = true }, ctx): Promise<CommitResult> {
    const att = await getLiveAttachment(attachmentId, ctx.userId);
    if (!att) return { ok: false, code: "not_found" };
    // Defence in depth: the stored bytes must pass the same validator again.
    const payload = att.dataUri.replace(/^data:[^,]*;base64,/, "");
    const checked = validateLogoUpload(Buffer.from(payload, "base64"));
    if (!checked.ok) return { ok: false, code: checked.code };
    // Single use: claim the upload atomically BEFORE storing, so two clicks cannot both write.
    if (!(await consumeAttachment(att.id, ctx.userId))) return { ok: false, code: "not_found" };
    if (!(await setCompanyLogo(ctx.userId, checked.dataUri))) return { ok: false, code: "companyRequired" };

    let modeChanged = false;
    if (useOnInvoice) {
      try {
        const template = await getPdfTemplate(ctx.userId);
        if (template.logoMode !== "own") {
          await upsertPdfTemplate(ctx.userId, { logoMode: "own" });
          modeChanged = true;
        } else {
          modeChanged = true;
        }
      } catch {
        // The logo IS stored: never report failure for it. The card says the mode was kept.
        modeChanged = false;
      }
    }
    return { ok: true, summary: { logoSaved: true, modeChanged: useOnInvoice ? modeChanged : true } };
  },
};

export const removeCompanyLogoTool: AssistantTool<Record<string, never>> = {
  name: "remove_company_logo",
  description: "Ask to delete the stored invoice logo. This does NOT delete anything: it shows a confirmation card the user must press.",
  level: "confirm",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  parse: (raw) => parseStrictObject<Record<string, never>>(raw ?? {}, {}),

  async execute(_input, ctx) {
    const [logo, template] = await Promise.all([getCompanyLogo(ctx.userId), getPdfTemplate(ctx.userId)]);
    if (!logo) return { status: "no_change" };
    const changes: FieldChange[] = template.logoMode === "own" ? [{ field: "logoMode", from: "own", to: "monogram" }] : [];
    return preparePending({
      ctx,
      tool: "remove_company_logo",
      input: {},
      state: { currentLogoSha256: sha256Hex(logo.dataUri), logoMode: template.logoMode },
      action: "logoRemove",
      summary: { changes },
    });
  },

  async snapshot(_input, ctx) {
    const [logo, template] = await Promise.all([getCompanyLogo(ctx.userId), getPdfTemplate(ctx.userId)]);
    if (!logo) return null;
    return { currentLogoSha256: sha256Hex(logo.dataUri), logoMode: template.logoMode };
  },

  async commit(_input, ctx): Promise<CommitResult> {
    const template = await getPdfTemplate(ctx.userId);
    await clearCompanyLogo(ctx.userId);
    if (template.logoMode === "own") await upsertPdfTemplate(ctx.userId, { logoMode: "monogram" });
    return { ok: true, summary: { removed: true } };
  },
};
