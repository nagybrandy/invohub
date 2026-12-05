// lib/assistant/tools/email-template-tool.ts
// update_email_template (confirm): change the subject and/or plain-text body of
// one e-mail template. This is text that goes to the user's customers, so:
//   - plain text only: no HTML (`<` + letter), the bodyHtml is built SERVER-side
//     by escaping the text and wrapping paragraphs;
//   - the model adds NO links: no URL, `www.` or e-mail address that is not
//     already in the stored template (links only via the {{paymentLink}} placeholder);
//   - placeholders must be in TEMPLATE_VARIABLE_KEYS;
//   - a template that already carries formatting or links (anchors, images,
//     tables) is not rewritten from plain text: the user edits it in Settings.
import { createHash } from "crypto";
import { preparePending } from "@/lib/assistant/tools/confirm-shared";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool, CommitResult } from "@/lib/assistant/tools/types";
import { sanitizeHeaderValue } from "@/lib/email/sanitize";
import { htmlToText, TEMPLATE_VARIABLE_KEYS } from "@/lib/email/templates/editor";
import { getEmailTemplateByType, updateEmailTemplate, type EmailTemplateRecord } from "@/lib/email/templates/service";
import { EMAIL_TEMPLATE_TYPES, type EmailTemplateType } from "@/lib/email/templates/types";

type Input = { type: EmailTemplateType; subject?: string; bodyText?: string };

const HTML_LIKE = /<\s*[a-zA-Z!/]/;
const URL_LIKE = /(https?:\/\/|www\.)[^\s]+/gi;
const EMAIL_LIKE = /[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/g;
const DOMAIN_LIKE = /(?<![\p{L}\p{N}@.])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:hu|com|net|org|eu|io|info|biz|co|de|at|uk|us|ru|cn|app|xyz|online|site|top|shop|link|me|ly|to|cc|tk|ml|ga|cf|gq|pw|ro|sk|cz|pl|nl|fr|it|es)\b(?:\/\S*)?/giu;
const IBAN_LIKE = /(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?(?![A-Za-z0-9])/g;
const HU_ACCOUNT_LIKE = /(?<![\d-])\d{8}(?:[ -]?\d{8}){1,2}(?![\d-])/g;
const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
/** Markup a plain-text rewrite would destroy. */
const RICH_MARKUP = /<\s*(a|img|table|tr|td|style|script|iframe|form|button)\b/i;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Plain text -> escaped paragraphs. The only HTML the assistant can ever write. */
export function textToSafeHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/** Why `text` may not be written, or null. `stored` is everything the template already contains. */
export function refuseReason(text: string, stored: string): string | null {
  if (HTML_LIKE.test(text)) return "html";
  const known = (re: RegExp) => new Set((stored.match(re) ?? []).map((m) => m.toLowerCase()));
  const storedUrls = known(URL_LIKE);
  const storedMails = known(EMAIL_LIKE);
  const storedDomains = known(DOMAIN_LIKE);
  for (const m of text.match(URL_LIKE) ?? []) if (!storedUrls.has(m.toLowerCase())) return "link";
  for (const m of text.match(DOMAIN_LIKE) ?? []) if (!storedDomains.has(m.toLowerCase())) return "link";
  const squash = (v: string) => v.replace(/[\s-]/g, "").toUpperCase();
  const storedAccounts = new Set([...(stored.match(IBAN_LIKE) ?? []), ...(stored.match(HU_ACCOUNT_LIKE) ?? [])].map(squash));
  for (const m of [...(text.match(IBAN_LIKE) ?? []), ...(text.match(HU_ACCOUNT_LIKE) ?? [])]) {
    if (!storedAccounts.has(squash(m))) return "account_number";
  }
  for (const m of text.match(EMAIL_LIKE) ?? []) if (!storedMails.has(m.toLowerCase())) return "email_address";
  for (const m of text.matchAll(PLACEHOLDER)) {
    if (!(TEMPLATE_VARIABLE_KEYS as readonly string[]).includes(m[1]!)) return "unknown_placeholder";
  }
  return null;
}

function storedBodyText(t: EmailTemplateRecord): string {
  return (t.bodyText ?? htmlToText(t.bodyHtml)).trim();
}

export const updateEmailTemplateTool: AssistantTool<Input> = {
  name: "update_email_template",
  description:
    "Ask to change the subject and/or plain-text body of ONE e-mail template (text sent to the user's customers). Plain text only: no HTML, no links, no e-mail addresses (use the {{paymentLink}} placeholder where the template already has it). This does NOT save anything: it shows a confirmation card with old and new text.",
  level: "confirm",
  parameters: {
    type: "object",
    properties: {
      type: { type: "string", enum: [...EMAIL_TEMPLATE_TYPES] },
      subject: { type: "string", description: "max 200 chars, plain text" },
      bodyText: { type: "string", description: "max 5000 chars, plain text, blank line = new paragraph" },
    },
    required: ["type"],
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<Input>(raw, {
      type: { type: "enum", required: true, values: EMAIL_TEMPLATE_TYPES },
      subject: { type: "string", max: 200 },
      bodyText: { type: "string", max: 5000 },
    }),

  async execute(input, ctx) {
    const template = await getEmailTemplateByType(ctx.userId, input.type);
    if (!template) return { status: "not_found" };
    const stored = `${template.subject}\n${template.bodyHtml}\n${template.bodyText ?? ""}`;
    for (const text of [input.subject, input.bodyText]) {
      if (text === undefined) continue;
      const reason = refuseReason(text, stored);
      if (reason) return { status: "refused", reason, hint: "Plain text only, no HTML, no new links or e-mail addresses, known placeholders only." };
    }
    if (input.subject !== undefined && /[\r\n]/.test(input.subject)) return { status: "invalid", fields: ["subject"] };
    if (input.bodyText !== undefined && RICH_MARKUP.test(template.bodyHtml)) {
      return { status: "not_allowed", reason: "template_has_formatting", settingsRoute: "/settings/templates", hint: "This template has links or formatting. Ask the user to edit the body in Settings." };
    }

    const changes = [] as { field: string; from: string; to: string }[];
    if (input.subject !== undefined && sanitizeHeaderValue(input.subject) !== template.subject) {
      changes.push({ field: "subject", from: template.subject, to: sanitizeHeaderValue(input.subject) });
    }
    if (input.bodyText !== undefined && input.bodyText.trim() !== storedBodyText(template)) {
      changes.push({ field: "bodyText", from: storedBodyText(template), to: input.bodyText.trim() });
    }
    if (changes.length === 0) return { status: "no_change" };

    const patch: Record<string, unknown> = { type: input.type };
    for (const c of changes) patch[c.field] = c.to;
    return preparePending({
      ctx,
      tool: "update_email_template",
      input: patch,
      state: { id: template.id, subject: template.subject, bodyHtmlSha256: sha(template.bodyHtml), updatedAt: template.updatedAt },
      action: "emailTemplate",
      summary: { fields: [{ field: "template", value: input.type }], changes, links: [] },
    });
  },

  async snapshot(input, ctx) {
    const t = await getEmailTemplateByType(ctx.userId, input.type);
    return t ? { id: t.id, subject: t.subject, bodyHtmlSha256: sha(t.bodyHtml), updatedAt: t.updatedAt } : null;
  },

  async commit(input, ctx): Promise<CommitResult> {
    const t = await getEmailTemplateByType(ctx.userId, input.type);
    if (!t) return { ok: false, code: "not_found" };
    const stored = `${t.subject}\n${t.bodyHtml}\n${t.bodyText ?? ""}`;
    for (const text of [input.subject, input.bodyText]) {
      if (text !== undefined && refuseReason(text, stored)) return { ok: false, code: "refused" };
    }
    const update: { subject?: string; bodyHtml?: string; bodyText?: string } = {};
    if (input.subject !== undefined) update.subject = sanitizeHeaderValue(input.subject);
    if (input.bodyText !== undefined) {
      update.bodyHtml = textToSafeHtml(input.bodyText);
      update.bodyText = input.bodyText;
    }
    const saved = await updateEmailTemplate(ctx.userId, t.id, update);
    if (!saved) return { ok: false, code: "not_found" };
    return { ok: true, summary: { changed: Object.keys(update).filter((k) => k !== "bodyText").length } };
  },
};
