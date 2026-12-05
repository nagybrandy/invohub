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
});
