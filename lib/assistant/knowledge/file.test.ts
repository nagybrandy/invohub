import { getFaqKnowledge, validateFaqKnowledge } from "@/lib/assistant/knowledge/faq";
import { SECTION_META, exclusionReason } from "@/lib/assistant/knowledge/sections";

describe("committed digitalconto-faq.json", () => {
  const knowledge = getFaqKnowledge()!;

  it("passes the schema check", () => {
    expect(knowledge).not.toBeNull();
    expect(knowledge.schema_version).toBe(1);
    expect(knowledge.content_hash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("has the same ids in both languages", () => {
    const ids = (lang: string) => knowledge.entries.filter((e) => e.lang === lang).map((e) => e.id).sort();
    expect(ids("hu")).toEqual(ids("en"));
    expect(ids("hu").length).toBeGreaterThan(90);
  });

  it("knows every section and carries deep links with the #faq- hash", () => {
    for (const e of knowledge.entries) {
      expect(SECTION_META[e.section.id]).toBeDefined();
      expect(e.url).toMatch(/^https:\/\/digitalconto\.hu\/(hu\/gyik|faq)\/#faq-/);
      expect(e.url.endsWith(`#${e.id}`)).toBe(true);
      expect(e.answer.length).toBeLessThanOrEqual(6000);
    }
  });

  it("flags DigitalConto's own fees and services as excluded, with a reason", () => {
    const fees = knowledge.entries.filter((e) => e.section.id === "our-fees");
    expect(fees.length).toBeGreaterThan(0);
    for (const e of fees) {
      expect(e.excluded).toBe(true);
      expect(e.excluded_reason).toBeTruthy();
    }
    for (const e of knowledge.entries) expect(e.excluded).toBe(exclusionReason(e) !== null);
  });

  it("rejects malformed knowledge", () => {
    expect(validateFaqKnowledge(null)).toBeNull();
    expect(validateFaqKnowledge({ schema_version: 2, entries: [] })).toBeNull();
    expect(validateFaqKnowledge({ ...knowledge, entries: [{ ...knowledge.entries[0], url: "https://evil.example/" }] })).toBeNull();
  });

  // Included entries may quote statutory amounts (rates, thresholds, minimum contributions) but never
  // a DigitalConto service fee. Any new entry with an amount must be reviewed and added here by a person.
  const AMOUNT = /\d[\d\s.,]*\s*(ft|huf|eur|€|forint)\b|€\s*\d|\b(eur|huf)\s*\d|per (hour|month)|\+\s*(áfa|vat)|óránként/i;
  const STATUTORY_AMOUNT_IDS = [
    "faq-choosing-a-tax-scheme--when-is-kata",
    "faq-choosing-a-tax-scheme--how-atalanyado-works",
    "faq-taxes-and-deadlines--what-will-i-owe",
    "faq-hipa-mkik--what-is-hipa",
    "faq-hipa-mkik--what-is-mkik",
    "faq-immigration--permit-income-threshold",
    "faq-payroll--minimum-wage-2026",
    "faq-kft-matters--dividend-tax",
    "faq-key-figures--key-figures-table",
  ];

  it("no included entry quotes an amount unless it is on the reviewed statutory allow-list (no DigitalConto fees)", () => {
    const offenders = knowledge.entries.filter((e) => !e.excluded && AMOUNT.test(e.answer) && !STATUTORY_AMOUNT_IDS.includes(e.id)).map((e) => `${e.id}@${e.lang}`);
    expect(offenders).toEqual([]);
  });

  it("the entries found to quote DigitalConto fees are excluded", () => {
    for (const id of [
      "faq-kft-matters--kft-on-hold",
      "faq-when-something-goes-wrong--nav-audit",
      "faq-when-something-goes-wrong--nav-response-time",
      "faq-when-something-goes-wrong--missed-filings",
      "faq-kft-matters--year-end",
      "faq-pausing-closing--suspension",
    ]) {
      expect(knowledge.entries.filter((e) => e.id === id).every((e) => e.excluded)).toBe(true);
    }
  });
});
