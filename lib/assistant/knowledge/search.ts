// lib/assistant/knowledge/search.ts
// In-memory BM25 over the DigitalConto FAQ (spec §6.4). Pure TypeScript, no network, no
// embeddings. Fields: question (weight 3), section title (1), answer (1). Both languages
// are searched whatever the question's language; hits are de-duplicated by id and the
// entry in the question's language is preferred. Excluded entries are never indexed.
import { getFaqKnowledge, type FaqRecord } from "@/lib/assistant/knowledge/faq";

export const BM25_K1 = 1.2;
export const BM25_B = 0.75;
const FIELD_WEIGHTS = { question: 3, section: 1, answer: 1 } as const;
const SYNONYM_WEIGHT = 0.6;
const MIN_COVERAGE = 0.25;

/**
 * A hit needs at least this BM25 score. Set from the fixtures in search.test.ts: every
 * in-FAQ paraphrase scores above it, every out-of-scope question below it.
 */
export const FAQ_MIN_SCORE = 3.5;
/** Below FAQ_MIN_SCORE but above this, a question still "smells like" FAQ territory (used by the citation backstop). */
export const FAQ_TOPICAL_SCORE = 2.5;
export const FAQ_MAX_HITS = 3;

const STOP_WORDS = new Set(
  (
    "a az egy es vagy hogy mi mit mikor hol hogyan miert melyik mely van volt lesz nem ne is meg csak mar fel ki be el " +
    "en te o mi ti ok engem nekem velem tole nekunk kell kellene lehet lehetek tud tudok tudom szeretnem szeretne kerlek " +
    "the an and or of to in on at for is are was were be been do does did can could should would will i me my you your we our it its " +
    "that this these those with from by as what which when where how why who whom if so about into than then there not no yes " +
    "milyen ido at mennyi mennyibe kerul kerulne much many like good best recommend please tell give make get"
  ).split(" "),
);

/** Common Hungarian case endings and English inflections, longest first. */
const SUFFIXES = [
  "okat", "ekat", "akat", "oknak", "eknek", "aknak", "kent", "ban", "ben", "bol", "rol", "tol", "nak", "nek", "val", "vel", "hoz", "hez", "hol",
  "nal", "nel", "ert", "ing", "ed", "es", "ok", "ek", "ak", "on", "en", "ot", "et", "at", "ra", "re", "ba", "be", "ig", "s", "t", "k",
];

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function stem(word: string): string {
  for (const suffix of SUFFIXES) {
    if (!word.endsWith(suffix)) continue;
    const stemmed = word.slice(0, -suffix.length);
    const min = suffix.length === 1 ? 3 : 4;
    if (stemmed.length >= min) return stemmed;
  }
  return word;
}

export function tokenize(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
    .map(stem);
}

/** Synonym groups (written unstemmed; stemmed on load). A query token pulls in the rest of its group. */
const SYNONYM_GROUPS: string[][] = [
  ["afa", "vat"],
  ["aam", "adomentes", "adomentesseg", "exempt", "exemption", "mentesseg"],
  ["vallalkozo", "vallalkozas", "entrepreneur", "entrepreneurship", "proprietor", "sole"],
  ["atalanyado", "atalanyadozas", "atalany", "flat"],
  ["iparuzesi", "hipa", "local"],
  ["tb", "tarsadalombiztositas", "social", "security"],
  ["szamla", "szamlazas", "szamlazz", "invoice", "invoicing"],
  ["arfolyam", "exchange"],
  ["ado", "tax"],
  ["hatarido", "deadline", "deadlines"],
  ["fizet", "fizetes", "pay", "payment"],
  ["eu", "unios", "kozossegi"],
  ["ellenorzes", "audit", "auditing"],
  ["tartozas", "debt"],
  ["osztalek", "dividend", "dividends"],
  ["minimalber", "minimum", "wage"],
  ["szunetel", "szunetelés", "suspension", "pause"],
  ["megszunt", "megszuntetes", "closing", "termination", "close"],
  ["bevallas", "return", "filing", "filings"],
  ["kulfoldi", "foreign", "abroad", "kulfold"],
  ["penznem", "currency"],
  ["kesve", "keses", "late"],
  ["ugyfel", "client", "customer"],
  ["bankszamla", "bank"],
  ["egeszsegbiztositas", "health", "insurance"],
  ["kamara", "kamarai", "chamber", "mkik"],
  ["ertekhatar", "hatarertek", "threshold"],
  ["nyugta", "receipt", "receipts"],
  ["keszpenz", "cash"],
  ["forrasado", "withholding"],
  ["alkalmazott", "munkavallalo", "employee", "employees"],
  ["szabadsag", "leave"],
  ["tartozkodasi", "residence", "permit"],
];

const SYNONYMS: Map<string, string[]> = (() => {
  const map = new Map<string, Set<string>>();
  for (const group of SYNONYM_GROUPS) {
    const stems = [...new Set(group.map((w) => stem(fold(w))))];
    for (const s of stems) {
      const set = map.get(s) ?? new Set<string>();
      for (const other of stems) if (other !== s) set.add(other);
      map.set(s, set);
    }
  }
  return new Map([...map].map(([k, v]) => [k, [...v]]));
})();

type Doc = { entry: FaqRecord; tf: Map<string, number>; length: number; head: Set<string> };

export type FaqIndex = { docs: Doc[]; df: Map<string, number>; avgLength: number };

export function buildFaqIndex(entries: readonly FaqRecord[]): FaqIndex {
  const docs: Doc[] = [];
  const df = new Map<string, number>();
  for (const entry of entries) {
    if (entry.excluded) continue; // excluded entries never enter the index
    const tf = new Map<string, number>();
    const head = new Set<string>(); // terms of the question and section title
    let length = 0;
    const add = (text: string, weight: number, inHead = false) => {
      for (const token of tokenize(text)) {
        if (inHead) head.add(token);
        tf.set(token, (tf.get(token) ?? 0) + weight);
        length += weight;
      }
    };
    add(entry.question, FIELD_WEIGHTS.question, true);
    add(entry.section.title, FIELD_WEIGHTS.section, true);
    add(entry.answer, FIELD_WEIGHTS.answer);
    for (const token of tf.keys()) df.set(token, (df.get(token) ?? 0) + 1);
    docs.push({ entry, tf, length, head });
  }
  const avgLength = docs.length ? docs.reduce((n, d) => n + d.length, 0) / docs.length : 0;
  return { docs, df, avgLength };
}

let defaultIndex: FaqIndex | null | undefined;

function getDefaultIndex(): FaqIndex | null {
  if (defaultIndex === undefined) {
    const knowledge = getFaqKnowledge();
    defaultIndex = knowledge ? buildFaqIndex(knowledge.entries) : null;
  }
  return defaultIndex;
}

/** Test hook: forget the cached default index (after setFaqKnowledgeForTests). */
export function resetFaqIndexForTests(): void {
  defaultIndex = undefined;
}

export function detectLang(text: string): "hu" | "en" {
  const folded = fold(text);
  if (/[áéíóöőúüű]/i.test(text)) return "hu";
  const words = folded.split(/[^a-z0-9]+/);
  const hu = words.filter((w) => /^(a|az|egy|mi|mit|hogyan|melyik|mikor|kell|van|nem|hol|miert|szamla|ado|adot|fizetek|vagyok|lehet)$/.test(w)).length;
  const en = words.filter((w) => /^(the|is|are|do|does|how|what|which|when|where|can|i|my|you|to|for|of)$/.test(w)).length;
  return hu > en ? "hu" : "en";
}

export type FaqHit = { entry: FaqRecord; score: number };
export type FaqSearchResult = {
  /** Up to `limit` entries scoring at least the threshold, best first. Empty means "no match". */
  hits: FaqHit[];
  /** Best score before thresholding (0 when nothing matched). */
  topScore: number;
  /** True when the question is close enough to FAQ territory that an uncited answer must not be given. */
  topical: boolean;
};

export type SearchOptions = { index?: FaqIndex | null; limit?: number; minScore?: number };

export function searchFaq(query: string, options: SearchOptions = {}): FaqSearchResult {
  const empty: FaqSearchResult = { hits: [], topScore: 0, topical: false };
  const index = options.index === undefined ? getDefaultIndex() : options.index;
  if (!index || index.docs.length === 0) return empty;

  const terms = new Map<string, number>(); // term -> query weight
  const original = [...new Set(tokenize(query))];
  for (const token of original) terms.set(token, 1);
  if (terms.size === 0) return empty;
  for (const token of [...terms.keys()]) {
    for (const syn of SYNONYMS.get(token) ?? []) if (!terms.has(syn)) terms.set(syn, SYNONYM_WEIGHT);
  }

  const n = index.docs.length;
  const known = original.filter((t) => index.df.has(t) || (SYNONYMS.get(t) ?? []).some((syn) => index.df.has(syn)));
  if (known.length === 0) return empty;
  const scored: FaqHit[] = [];
  for (const doc of index.docs) {
    let score = 0;
    for (const [term, weight] of terms) {
      const f = doc.tf.get(term);
      if (!f) continue;
      const nq = index.df.get(term) ?? 0;
      const idf = Math.log(1 + (n - nq + 0.5) / (nq + 0.5));
      score += weight * idf * ((f * (BM25_K1 + 1)) / (f + BM25_K1 * (1 - BM25_B + (BM25_B * doc.length) / index.avgLength)));
    }
    if (score <= 0) continue;
    // Gates: (1) the topic must appear in the question or section title (a lone answer-body word
    // such as "Budapest" is not a topic); (2) the hit must explain at least a third of the terms
    // the FAQ knows about, directly or through a synonym. Words the FAQ never uses are chatter.
    const has = (set: Map<string, number> | Set<string>, t: string) => set.has(t) || (SYNONYMS.get(t) ?? []).some((syn) => set.has(syn));
    if (!known.some((t) => has(doc.head, t))) continue;
    const covered = known.filter((t) => has(doc.tf, t)).length;
    if (covered / known.length < MIN_COVERAGE) continue;
    scored.push({ entry: doc.entry, score });
  }

  // De-duplicate across languages, preferring the question's language, then the higher score.
  const lang = detectLang(query);
  const best = new Map<string, FaqHit>();
  for (const hit of scored) {
    const current = best.get(hit.entry.id);
    const prefer = !current || (hit.entry.lang === lang && current.entry.lang !== lang && hit.score >= current.score * 0.6) || (hit.entry.lang === current.entry.lang ? hit.score > current.score : hit.score > current.score * 1.6 && current.entry.lang !== lang);
    if (prefer) best.set(hit.entry.id, hit);
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const topScore = ranked[0]?.score ?? 0;
  const min = options.minScore ?? FAQ_MIN_SCORE;
  const hits = ranked.filter((h) => h.score >= min && h.score > 0).slice(0, options.limit ?? FAQ_MAX_HITS);
  return { hits, topScore, topical: topScore >= FAQ_TOPICAL_SCORE };
}
