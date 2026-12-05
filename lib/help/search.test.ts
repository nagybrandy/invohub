import { searchHelp, highlightQuery, MIN_HELP_QUERY_LENGTH } from "@/lib/help/search";

const slugs = (q: string) => searchHelp(q, "hu").results.map((r) => r.video.slug);

describe("searchHelp", () => {
  it("is accent-insensitive: 'szamla' finds 'Számla kiállítása' first", () => {
    const { results, exact } = searchHelp("szamla", "hu");
    expect(exact).toBe(true);
    expect(results[0].video.slug).toBe("szamla-kiallitasa");
    expect(results[0].titleSegments.some((s) => s.match && s.text === "Számla")).toBe(true);
  });

  it("finds Sztornó (V7) from 'sztorno' without the accent and ranks it first", () => {
    const { results } = searchHelp("sztorno", "hu");
    expect(results[0].video.slug).toBe("sztorno-szamla");
    expect(results.map((r) => r.video.slug)).toContain("helyesbito-szamla");
    expect(results.map((r) => r.video.slug)).toContain("szamla-kiallitasa");
  });

  it("is case-insensitive and finds the devizás video with a chapter hit for ARFOLYAM", () => {
    const { results } = searchHelp("ARFOLYAM", "hu");
    const devizas = results.find((r) => r.video.slug === "devizas-szamla");
    expect(devizas).toBeDefined();
    const chapterHit = devizas!.hits.find((h) => h.kind === "chapter");
    expect(chapterHit?.atSeconds).toBe(55);
  });

  it("uses a suffix fallback for inflected terms", () => {
    // "árfolyamot" is not in the corpus, its stem "árfolyam" is.
    expect(slugs("arfolyamot")).toContain("devizas-szamla");
  });

  it("finds Díjbekérő through the 'proforma' keyword and reports the matched keyword", () => {
    const { results } = searchHelp("proforma", "hu");
    expect(results[0].video.slug).toBe("dijbekero");
    expect(results[0].matchedKeyword?.toLowerCase()).toContain("proforma");
  });

  it("ANDs multiple terms: 'nav teszt' finds the NAV video", () => {
    const { results, exact } = searchHelp("nav teszt", "hu");
    expect(exact).toBe(true);
    expect(results[0].video.slug).toBe("nav-online-szamla-bekotese");
  });

  it("falls back to OR results flagged exact:false when no video has every term", () => {
    const { results, exact } = searchHelp("sztorno xyzzyq", "hu");
    expect(exact).toBe(false);
    expect(results[0].video.slug).toBe("sztorno-szamla");
  });

  it("never returns coming_soon videos", () => {
    for (const q of ["barion", "webshop", "asszisztens", "camt.053", "woocommerce", "kivonat"]) {
      const { results } = searchHelp(q, "hu");
      for (const r of results) expect(r.video.status).toBe("live");
    }
    expect(searchHelp("barion", "hu").results).toEqual([]);
    expect(searchHelp("webshop", "hu").results).toEqual([]);
    expect(searchHelp("asszisztens", "hu").results).toEqual([]);
    expect(searchHelp("kivonat", "hu").results).toEqual([]);
    expect(searchHelp("camt.053", "hu").results).toEqual([]);
  });

  it("does not search below the minimum length", () => {
    expect(MIN_HELP_QUERY_LENGTH).toBe(2);
    expect(searchHelp("s", "hu")).toEqual({ results: [], exact: true });
    expect(searchHelp("   ", "hu")).toEqual({ results: [], exact: true });
  });

  it("returns nothing for nonsense", () => {
    expect(searchHelp("qzxqzxq", "hu").results).toEqual([]);
  });

  it("ranks title matches first and breaks ties by importance (lower order first)", () => {
    const { results } = searchHelp("szamla", "hu");
    const titleMatch = (r: (typeof results)[number]) => r.titleSegments.some((s) => s.match);
    const firstNonTitle = results.findIndex((r) => !titleMatch(r));
    if (firstNonTitle !== -1) {
      expect(results.slice(firstNonTitle).some(titleMatch)).toBe(false);
    }
    // Both "Számla kiállítása" and "Számla küldése…" start with the query; the more important one wins.
    const slugsInOrder = results.map((r) => r.video.slug);
    expect(slugsInOrder.indexOf("szamla-kiallitasa")).toBeLessThan(slugsInOrder.indexOf("email-kuldes-es-emlekeztetok"));
    const rest = results.slice(firstNonTitle === -1 ? results.length : firstNonTitle);
    for (let i = 1; i < rest.length; i += 1) {
      expect(rest[i - 1].score).toBeGreaterThanOrEqual(rest[i].score);
      if (rest[i - 1].score === rest[i].score) expect(rest[i - 1].video.order).toBeLessThan(rest[i].video.order);
    }
  });

  it("keeps original accented characters in highlight segments and snippets under 160 chars", () => {
    const { results } = searchHelp("sztorno", "hu");
    for (const r of results) {
      expect(r.hits.length).toBeLessThanOrEqual(3);
      for (const h of r.hits) {
        expect(h.snippet.length).toBeLessThanOrEqual(162);
        expect(h.segments.map((s) => s.text).join("")).toBe(h.snippet);
        expect(h.segments.some((s) => s.match)).toBe(true);
      }
    }
    const first = results[0].hits.flatMap((h) => h.segments).filter((s) => s.match).map((s) => s.text.toLowerCase());
    expect(first).toContain("sztornó");
  });

  it("lists chapter hits before step and transcript hits and counts the rest", () => {
    const { results } = searchHelp("sztorno", "hu");
    const kinds = results[0].hits.map((h) => h.kind);
    const order = ["chapter", "step", "transcript"];
    expect([...kinds].sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(kinds);
    expect(results[0].moreHits).toBeGreaterThan(0);
  });

  it("finds English terms too", () => {
    expect(slugs("invoice")).toContain("szamla-kiallitasa");
    expect(slugs("e-mail")).toContain("email-kuldes-es-emlekeztetok");
    expect(slugs("email")).toContain("email-kuldes-es-emlekeztetok");
  });
});

describe("highlightQuery", () => {
  it("highlights accent-folded matches in the original text", () => {
    expect(highlightQuery("A Sztornó számla", "sztorno")).toEqual([
      { text: "A ", match: false },
      { text: "Sztornó", match: true },
      { text: " számla", match: false },
    ]);
  });

  it("returns one plain segment for an empty query", () => {
    expect(highlightQuery("Számla", "")).toEqual([{ text: "Számla", match: false }]);
  });
});
