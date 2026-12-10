// lib/assistant/knowledge/parse-faq.ts
// Pure parser for the DigitalConto FAQ pages (https://digitalconto.hu/faq/ and
// /hu/gyik/). Each question is a <details class="dc-faq-item" id="faq-<section>--<slug>"
// data-dc-faq-section="<section>"> with a question span and an answer div. The ids are
// identical in both languages. Output is plain text only: no HTML reaches the model or the UI.

export type FaqLang = "hu" | "en";

export type FaqEntry = {
  id: string;
  lang: FaqLang;
  section: { id: string; title: string };
  question: string;
  answer: string;
  url: string;
  fetched_at: string;
};

export const FAQ_PAGE_URLS: Record<FaqLang, string> = {
  en: "https://digitalconto.hu/faq/",
  hu: "https://digitalconto.hu/hu/gyik/",
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—", hellip: "…" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** Inline text of a fragment: tags dropped, entities decoded, whitespace collapsed. */
function inlineText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/** Block HTML to plain text lines. Tables become "label: value" lines (header rows dropped). */
function htmlToText(html: string): string {
  let h = html.replace(/<thead[\s\S]*?<\/thead>/gi, "");
  h = h.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_m, row: string) => {
    const cells = [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => inlineText(c[1])).filter(Boolean);
    return cells.length ? `\n${cells.join(": ")}\n` : "";
  });
  h = h.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|div|ul|ol|h[1-6]|table|tr)>/gi, "\n");
  const text = decodeEntities(h.replace(/<[^>]*>/g, ""));
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function parseFaqHtml(html: string, lang: FaqLang, fetchedAt: string): FaqEntry[] {
  const pageUrl = FAQ_PAGE_URLS[lang];
  // Section titles in document order; an item belongs to the nearest title above it.
  const titles = [...html.matchAll(/<h3\b[^>]*dc-faq-section__title[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) => ({ at: m.index ?? 0, title: inlineText(m[1]) }));
  const entries: FaqEntry[] = [];

  for (const match of html.matchAll(/<details\b([^>]*)>([\s\S]*?)<\/details>/gi)) {
    const attrs = match[1];
    // The page repeats some questions in a "featured" strip with a featured- id prefix: skip those copies.
    if (!/dc-faq-item\b/.test(attrs) || /\bid="featured-/.test(attrs)) continue;
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1] ?? "";
    const sectionId = /data-dc-faq-section="([^"]+)"/.exec(attrs)?.[1] ?? "";
    const body = match[2];
    const question = inlineText(/<[^>]*data-dc-faq-question[^>]*>([\s\S]*?)<\/span>/i.exec(body)?.[1] ?? "");
    const answerStart = body.search(/<div\b[^>]*dc-faq-item__answer[^>]*>/i);
    let answer = "";
    if (answerStart >= 0) {
      const open = /<div\b[^>]*dc-faq-item__answer[^>]*>/i.exec(body.slice(answerStart))!;
      const inner = body.slice(answerStart + open[0].length);
      answer = htmlToText(inner.slice(0, inner.lastIndexOf("</div>") >= 0 ? inner.lastIndexOf("</div>") : undefined));
    }
    if (!id || !sectionId || !question || !answer) {
      throw new Error(`Malformed FAQ item "${id || "(no id)"}": id, section, question and answer are all required.`);
    }
    const at = match.index ?? 0;
    const title = [...titles].reverse().find((t) => t.at < at)?.title ?? sectionId;
    entries.push({ id, lang, section: { id: sectionId, title }, question, answer, url: `${pageUrl}#${id}`, fetched_at: fetchedAt });
  }

  if (entries.length === 0) throw new Error("No FAQ items found in the page markup.");
  return entries;
}
