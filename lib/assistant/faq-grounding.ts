// lib/assistant/faq-grounding.ts
// Retrieve-then-read, cite-or-refuse (spec §6.5). Done by the server, not left to the
// model's choice:
//   1. prepareFaq(question)  -> the per-turn <faq_entries> block (or none / unavailable);
//   2. finalizeFaqReply(...) -> strips [faq:<id>] markers, builds `sources` from the
//      knowledge file (never from model text), sets the tax disclaimer from entry
//      metadata, and replaces an uncited tax/FAQ-topic answer with a fixed notice.
import { getFaqKnowledge, sectionIsTax } from "@/lib/assistant/knowledge/faq";
import { searchFaq, tokenize, type FaqHit } from "@/lib/assistant/knowledge/search";
import { wrapFaqEntries, type FaqPromptEntry } from "@/lib/assistant/prompt";

export type FaqSource = { id: string; question: string; url: string; sectionTitle: string; fetchedAt: string };
export type FaqNotice = "noMatch" | "unavailable";

export type FaqPrep = {
  block: string;
  hits: FaqHit[];
  topical: boolean;
  taxLike: boolean;
  unavailable: boolean;
};

/** Words that make a question a tax/knowledge question even when the FAQ index finds nothing (spec §6.5.3). */
const TAX_KEYWORDS = new Set(
  [
    "áfa", "vat", "adó", "tax", "járulék", "járulékok", "contribution", "contributions", "tb", "aam", "kata", "átalányadó", "flat-rate",
    "bevallás", "határidő", "deadline", "szja", "iparűzési", "hipa", "nav", "adószám", "osztalék", "dividend", "társadalombiztosítás",
    "egészségbiztosítás", "taj", "residence",
  ].flatMap((w) => tokenize(w)),
);

export function looksLikeTaxQuestion(question: string): boolean {
  return tokenize(question).some((t) => TAX_KEYWORDS.has(t));
}

export function prepareFaq(question: string): FaqPrep {
  const knowledge = getFaqKnowledge();
  const taxLike = looksLikeTaxQuestion(question);
  if (!knowledge) return { block: wrapFaqEntries("unavailable"), hits: [], topical: false, taxLike, unavailable: true };
  const { hits, topical } = searchFaq(question);
  const entries: FaqPromptEntry[] = hits.map((h) => ({ id: h.entry.id, question: h.entry.question, answer: h.entry.answer, section: h.entry.section.title }));
  return { block: wrapFaqEntries(entries), hits, topical, taxLike, unavailable: false };
}

export type FaqOutcome = { reply: string; sources: FaqSource[]; disclaimer?: "tax"; notice?: FaqNotice };

const MARKER = /\s?\[faq:([^\]\s]+)\]/gi;

export function finalizeFaqReply(reply: string, prep: FaqPrep, toolsUsed: string[]): FaqOutcome {
  const allowed = new Map(prep.hits.map((h) => [h.entry.id, h.entry]));
  const cited: string[] = [];
  for (const m of reply.matchAll(MARKER)) {
    const id = m[1];
    if (allowed.has(id) && !cited.includes(id)) cited.push(id);
  }
  const visible = reply.replace(MARKER, "").replace(/[ \t]{2,}/g, " ").replace(/ +([.,;:!?])/g, "$1").trim();

  if (cited.length > 0) {
    const sources = cited.slice(0, 3).map((id) => {
      const e = allowed.get(id)!;
      return { id, question: e.question, url: e.url, sectionTitle: e.section.title, fetchedAt: e.fetched_at };
    });
    const tax = cited.some((id) => sectionIsTax(allowed.get(id)!.section.id));
    return { reply: visible, sources, ...(tax ? { disclaimer: "tax" as const } : {}) };
  }

  // Backstop: an uncited answer to a tax/FAQ-topic question never reaches the user.
  // A clarifying question (ends with "?" and states no figure) is not a factual claim: normal
  // invoicing turns ("Melyik ügyfélnek szóljon a számla?") must pass.
  const clarifying = visible.endsWith("?") && !/\d/.test(visible);
  const knowledgeQuestion = prep.topical || prep.taxLike;
  if (knowledgeQuestion && toolsUsed.length === 0 && visible !== "" && !clarifying) {
    return { reply: "", sources: [], notice: prep.unavailable ? "unavailable" : "noMatch" };
  }
  return { reply: visible, sources: [] };
}
