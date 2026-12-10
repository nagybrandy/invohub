import { HELP_GROUPS, HELP_VIDEOS, helpVideoText, searchHelpVideos } from "@/lib/help/videos";

describe("help video catalogue", () => {
  it("has the 15 most important features, each in a known group, with unique ids", () => {
    expect(HELP_VIDEOS).toHaveLength(15);
    expect(new Set(HELP_VIDEOS.map((v) => v.id)).size).toBe(15);
    for (const v of HELP_VIDEOS) expect(HELP_GROUPS.map((g) => g.id)).toContain(v.group);
  });

  it("every entry has a Hungarian and an English title, summary and steps", () => {
    for (const v of HELP_VIDEOS) {
      for (const lang of ["hu", "en"] as const) {
        expect(v.title[lang].length).toBeGreaterThan(3);
        expect(v.summary[lang].length).toBeGreaterThan(10);
        expect(v.steps[lang].length).toBeGreaterThanOrEqual(3);
      }
      expect(v.steps.hu).toHaveLength(v.steps.en.length);
    }
  });

  it("ships placeholders only: no video file until the recordings exist", () => {
    expect(HELP_VIDEOS.every((v) => v.videoUrl === null)).toBe(true);
  });

  it("falls back to English for other interface languages", () => {
    expect(helpVideoText(HELP_VIDEOS[0], "de").title).toBe(HELP_VIDEOS[0].title.en);
    expect(helpVideoText(HELP_VIDEOS[0], "hu").title).toBe(HELP_VIDEOS[0].title.hu);
  });
});

describe("searchHelpVideos", () => {
  it("returns everything for an empty query", () => {
    expect(searchHelpVideos("", "hu")).toHaveLength(15);
  });

  it("matches titles, steps and transcripts, accent- and case-insensitively", () => {
    const ids = searchHelpVideos("sztorno", "hu").map((v) => v.id);
    expect(ids).toContain("storno-and-correction");
    expect(searchHelpVideos("WOOCOMMERCE", "hu").map((v) => v.id)).toContain("woocommerce");
    expect(searchHelpVideos("technikai felhasznalo", "hu").map((v) => v.id)).toContain("nav-connection");
  });

  it("needs every word to match and ranks title hits first", () => {
    expect(searchHelpVideos("nyugta zzzz", "hu")).toHaveLength(0);
    expect(searchHelpVideos("nyugta", "hu")[0].id).toBe("receipt");
  });

  it("searches the English text for English users", () => {
    expect(searchHelpVideos("reminder", "en").map((v) => v.id)).toContain("payment-reminders");
  });
});
