// lib/email/templates/render.ts
// Simple {{variable}} substitution for email templates.
import type { TemplateVariables } from "@/lib/email/templates/types";

export function renderTemplate(
  template: string,
  variables: TemplateVariables
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = variables[key as keyof TemplateVariables];
    return value ?? "";
  });
}

const PAYMENT_LINK_HREF = String.raw`<a\b[^>]*\bhref\s*=\s*["']\s*\{\{paymentLink\}\}\s*["'][^>]*>[\s\S]*?<\/a>`;
const PAYMENT_ONLY_PARAGRAPH = new RegExp(
  String.raw`<p\b[^>]*>(?:\s|&nbsp;)*(?:${PAYMENT_LINK_HREF}(?:\s|&nbsp;)*)+<\/p>`,
  "gi"
);
const PAYMENT_ANCHOR = new RegExp(PAYMENT_LINK_HREF, "gi");

/** Without a payment link, drop the dead "Pay now" anchor (and a <p> left empty by it). */
function stripPaymentLinkHtml(html: string): string {
  return html.replace(PAYMENT_ONLY_PARAGRAPH, "").replace(PAYMENT_ANCHOR, "");
}

/** Without a payment link, drop every text line that mentions the placeholder. */
function stripPaymentLinkText(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.includes("{{paymentLink}}"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The one place both the senders and the editor preview build the mail bodies:
 * substitutes the placeholders and, when there is no payment link (there is no
 * payment page yet), removes the link instead of leaving a dead one.
 */
export function renderEmailBodies(
  template: { bodyHtml: string; bodyText?: string | null },
  variables: TemplateVariables
): { html: string; text: string } {
  const noLink = !variables.paymentLink;
  const html = noLink ? stripPaymentLinkHtml(template.bodyHtml) : template.bodyHtml;
  const text = template.bodyText ? (noLink ? stripPaymentLinkText(template.bodyText) : template.bodyText) : html;
  return { html: renderTemplate(html, variables), text: renderTemplate(text, variables) };
}
