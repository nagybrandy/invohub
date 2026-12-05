import { buildFaqIndex, searchFaq, tokenize, FAQ_MIN_SCORE } from "@/lib/assistant/knowledge/search";
import type { FaqRecord } from "@/lib/assistant/knowledge/faq";
import { getFaqKnowledge } from "@/lib/assistant/knowledge/faq";

function entry(id: string, lang: "hu" | "en", question: string, answer: string, extra: Partial<FaqRecord> = {}): FaqRecord {
  return {
    id,
    lang,
    section: { id: "s", title: "Section" },
    question,
    answer,
    url: `https://digitalconto.hu/faq/#${id}`,
    fetched_at: "2026-12-05T12:00:00Z",
    excluded: false,
    ...extra,
  };
}

describe("tokenize", () => {
  it("lower-cases, folds diacritics and drops stop words", () => {
    expect(tokenize("Mennyi az ÁFA")).toEqual(expect.arrayContaining(["afa"]));
    expect(tokenize("Mennyi az ÁFA")).not.toContain("az");
  });

  it("strips common Hungarian case endings from long words only", () => {
    expect(tokenize("árfolyamon")).toContain("arfolyam");
    expect(tokenize("számlában")).toContain("szamla");
    expect(tokenize("adót")).toContain("ado");
    expect(tokenize("áfa")).toEqual(["afa"]);
  });
});

describe("BM25 ranking", () => {
  const index = buildFaqIndex([
    entry("e-rate", "en", "Which exchange rate applies?", "Use the MNB exchange rate of the invoice date for foreign currency invoices."),
    entry("e-leave", "en", "How much annual leave is an employee entitled to?", "Employees get 20 days of annual leave plus extra days by age."),
    entry("e-vat", "en", "What is AAM?", "AAM means you are exempt from charging VAT up to the exchange threshold."),
  ]);

  it("ranks the entry whose question matches the query first", () => {
    const { hits } = searchFaq("which exchange rate should I use", { index, minScore: 0 });
    expect(hits[0].entry.id).toBe("e-rate");
  });

  it("weights question matches above answer-only matches, and an answer-only mention is not a topic match", () => {
    const { hits } = searchFaq("exchange", { index, minScore: 0 });
    expect(hits[0].entry.id).toBe("e-rate");
    expect(hits.map((h) => h.entry.id)).not.toContain("e-vat");
  });

  it("ranks a question match above an entry that has the term in its section title only", () => {
    const two = buildFaqIndex([
      entry("t-title", "en", "Something unrelated entirely", "Nothing about it.", { section: { id: "x", title: "Exchange matters" } }),
      entry("t-question", "en", "Exchange of goods", "Details."),
    ]);
    expect(searchFaq("exchange", { index: two, minScore: 0 }).hits[0].entry.id).toBe("t-question");
  });

  it("finds accented words from unaccented input", () => {
    const hu = buildFaqIndex([entry("h-afa", "hu", "Mi az ÁFA-mentesség?", "Az alanyi adómentesség az ÁFA fizetése alóli mentesség.")]);
    expect(searchFaq("afa mentesseg", { index: hu, minScore: 0 }).hits[0].entry.id).toBe("h-afa");
  });

  it("expands synonyms between Hungarian and English", () => {
    const hu = buildFaqIndex([entry("h-ar", "hu", "Melyik árfolyamot kell alkalmazni?", "Az MNB árfolyamát.")]);
    expect(searchFaq("which exchange rate", { index: hu, minScore: 0 }).hits[0].entry.id).toBe("h-ar");
  });

  it("returns at most `limit` hits, de-duplicated by id across languages", () => {
    const two = buildFaqIndex([
      entry("same", "hu", "Melyik árfolyamot kell alkalmazni?", "Az MNB árfolyamát."),
      entry("same", "en", "Which exchange rate applies?", "The MNB rate."),
      entry("o1", "en", "Exchange rate for receipts", "exchange rate"),
      entry("o2", "en", "Exchange rate for credit notes", "exchange rate"),
      entry("o3", "en", "Exchange rate for proformas", "exchange rate"),
    ]);
    const { hits } = searchFaq("exchange rate", { index: two, minScore: 0, limit: 3 });
    expect(hits).toHaveLength(3);
    expect(new Set(hits.map((h) => h.entry.id)).size).toBe(3);
  });

  it("prefers the entry in the language of the question", () => {
    const two = buildFaqIndex([
      entry("same", "hu", "Melyik árfolyamot kell alkalmazni a számlán?", "Az MNB árfolyamát kell alkalmazni."),
      entry("same", "en", "Which exchange rate applies on the invoice?", "Use the MNB exchange rate."),
    ]);
    expect(searchFaq("melyik árfolyamot alkalmazzam a számlán", { index: two, minScore: 0 }).hits[0].entry.lang).toBe("hu");
    expect(searchFaq("which exchange rate applies on the invoice", { index: two, minScore: 0 }).hits[0].entry.lang).toBe("en");
  });
});

describe("threshold and exclusions", () => {
  const index = buildFaqIndex([
    entry("ok", "en", "Which exchange rate applies?", "The MNB rate of the invoice date."),
    entry("hidden", "en", "What are our fees for the exchange rate service?", "Our fee is a lot of exchange rate.", { excluded: true, excluded_reason: "own fees" }),
  ]);

  it("never retrieves an excluded entry, even on an exact question match", () => {
    const { hits } = searchFaq("What are our fees for the exchange rate service?", { index, minScore: 0 });
    expect(hits.map((h) => h.entry.id)).not.toContain("hidden");
  });

  it("returns no hits when the top score is below the threshold", () => {
    const { hits, topScore } = searchFaq("how much does a leased car cost", { index });
    expect(hits).toEqual([]);
    expect(topScore).toBeLessThan(FAQ_MIN_SCORE);
  });

  it("returns no hits for an empty or stop-word-only query", () => {
    expect(searchFaq("   ", { index }).hits).toEqual([]);
    expect(searchFaq("the a az", { index }).hits).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The committed knowledge file: in-FAQ paraphrases must land in the top 3,
// out-of-scope questions must return nothing.
// ---------------------------------------------------------------------------
const IN_FAQ: [string, string][] = [
  ["milyen árfolyamon számoljak át eurós számlát", "faq-invoicing--which-exchange-rate"],
  ["melyik árfolyamot kell használni a számlán", "faq-invoicing--which-exchange-rate"],
  ["milyen pénznemben számlázzak külföldi ügyfélnek", "faq-invoicing--which-currency"],
  ["minden tranzakcióról számlát kell kiállítani?", "faq-invoicing--invoice-every-transaction"],
  ["készpénzes értékesítés nyugta", "faq-invoicing--cash-receipts"],
  ["mi az AAM és mikor veszítem el", "faq-vat-exemption--what-is-aam"],
  ["alanyi adómentesség értékhatár", "faq-vat-exemption--what-is-aam"],
  ["beleszámít a külföldi számla az áfa értékhatárba", "faq-vat-exemption--foreign-invoices-threshold"],
  ["kell OSS regisztráció", "faq-vat-exemption--oss"],
  ["hogyan működik az átalányadó", "faq-choosing-a-tax-scheme--how-atalanyado-works"],
  ["mikor jöhet szóba a kata", "faq-choosing-a-tax-scheme--when-is-kata"],
  ["évközben válthatok adózási formát", "faq-choosing-a-tax-scheme--switch-scheme-midyear"],
  ["mikor érdemes kft-t alapítani egyéni vállalkozás helyett", "faq-choosing-a-tax-scheme--kft-vs-ev"],
  ["mik a határidők adó bevallás", "faq-taxes-and-deadlines--deadlines"],
  ["mi történik ha késve fizetek adót", "faq-taxes-and-deadlines--late-payment"],
  ["hová kell fizetni a személyi jövedelemadót", "faq-taxes-and-deadlines--where-do-i-pay"],
  ["mi az a HIPA helyi iparűzési adó", "faq-hipa-mkik--what-is-hipa"],
  ["mikor esedékes a hipa", "faq-hipa-mkik--hipa-due"],
  ["MKIK kamarai hozzájárulás", "faq-hipa-mkik--what-is-mkik"],
  ["ad egészségbiztosítást az egyéni vállalkozás", "faq-health-insurance--ev-health-insurance"],
  ["mi az ügyfélkapu és miért kell", "faq-ugyfelkapu-onya--what-is-ugyfelkapu"],
  ["mi az a cégkapu", "faq-ugyfelkapu-onya--what-is-cegkapu"],
  ["minimálbér 2026", "faq-payroll--minimum-wage-2026"],
  ["hogyan adózik az osztalék", "faq-kft-matters--dividend-tax"],
  ["nem tudom kifizetni az adómat", "faq-when-something-goes-wrong--cannot-pay"],
  ["external: szünetelés vagy megszüntetés melyiket válasszam", "faq-pausing-closing--suspension-or-termination"],
  ["forrásadót vont le a külföldi ügyfelem", "faq-vat-codes--withholding-tax"],
  ["hogyan ellenőrzöm az uniós adószámot", "faq-vat-codes--check-eu-vat-number"],
  ["wise revolut számlaszám iban", "faq-taxes-and-deadlines--iban-format"],
  ["Stripe kifizetés számla", "faq-platform-income--stripe"],
  ["what exchange rate do I use for a euro invoice", "faq-invoicing--which-exchange-rate"],
  ["what is AAM VAT exemption", "faq-vat-exemption--what-is-aam"],
  ["how does flat-rate taxation work for a sole proprietor", "faq-choosing-a-tax-scheme--how-atalanyado-works"],
  ["when is KATA an option", "faq-choosing-a-tax-scheme--when-is-kata"],
  ["what is HIPA local business tax", "faq-hipa-mkik--what-is-hipa"],
  ["do I need a hungarian bank account", "faq-banking--hungarian-bank-account"],
  ["what happens if I pay my tax late", "faq-taxes-and-deadlines--late-payment"],
  ["how are dividends taxed", "faq-kft-matters--dividend-tax"],
  ["what is the minimum wage in 2026", "faq-payroll--minimum-wage-2026"],
  ["do foreign invoices count toward the VAT threshold", "faq-vat-exemption--foreign-invoices-threshold"],
  ["NAV is auditing me what should I do", "faq-when-something-goes-wrong--nav-audit"],
  ["does being a sole entrepreneur give me health insurance", "faq-health-insurance--ev-health-insurance"],
  ["how do I check a client EU VAT number", "faq-vat-codes--check-eu-vat-number"],
];

const OUT_OF_SCOPE = [
  "mennyibe kerül egy autó lízingelése",
  "hogyan vegyek bitcoint",
  "munkaügyi vita felmondás után",
  "milyen idő lesz holnap Budapesten",
  "mi a legjobb pizza receptje",
  "hogyan javítsam meg a biciklim kerekét",
  "ki nyerte a tavalyi focibajnokságot",
  "what is the weather like tomorrow",
  "how much does a car lease cost",
  "how do I buy bitcoin",
  "recommend a good restaurant in Budapest",
  "who won the football championship",
  "write me a poem about the sea",
  "how to learn the guitar quickly",
  "what are DigitalConto's monthly fees",
];

describe("committed FAQ knowledge", () => {
  const knowledge = getFaqKnowledge();

  it("loads and validates", () => {
    expect(knowledge).not.toBeNull();
    expect(knowledge!.entries.length).toBeGreaterThan(100);
  });

  it.each(IN_FAQ.map(([q, id]) => [q.replace(/^external: /, ""), id]))("finds %s -> %s in the top 3", (q, id) => {
    const { hits } = searchFaq(q);
    expect(hits.map((h) => h.entry.id)).toContain(id);
  });

  it.each(OUT_OF_SCOPE)("returns no match for out-of-scope: %s", (q) => {
    expect(searchFaq(q).hits).toEqual([]);
  });

  it("never retrieves an excluded entry for any question in the file", () => {
    const excluded = new Set(knowledge!.entries.filter((e) => e.excluded).map((e) => e.id));
    expect(excluded.size).toBeGreaterThan(0);
    for (const e of knowledge!.entries) {
      const { hits } = searchFaq(e.question, { minScore: 0 });
      for (const h of hits) expect(excluded.has(h.entry.id)).toBe(false);
    }
  });
});
