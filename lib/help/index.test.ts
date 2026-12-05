import {
  chapterAt,
  findHelpForRoute,
  formatTimestamp,
  getHelpVideo,
  getRelatedHelpVideos,
  listHelpTopics,
  listHelpVideos,
  listHelpVideosByTopic,
  pickText,
} from "@/lib/help";
import { ALL_HELP_VIDEOS } from "@/lib/help/videos";

const GATED = ["barion-fizetesi-link", "banki-kivonat-importalasa", "ai-asszisztens", "webshop-bovitmeny-beallitasa"];

describe("help selectors hide coming_soon entries", () => {
  it("listHelpVideos returns the 15 live videos by importance", () => {
    const list = listHelpVideos();
    expect(list).toHaveLength(15);
    expect(list.map((v) => v.order)).toEqual([...list.map((v) => v.order)].sort((a, b) => a - b));
    for (const slug of GATED) expect(list.find((v) => v.slug === slug)).toBeUndefined();
  });

  it("getHelpVideo is null for unknown and for every coming_soon slug", () => {
    expect(getHelpVideo("szamla-kiallitasa")?.title.hu).toBe("Számla kiállítása");
    expect(getHelpVideo("nincs-ilyen")).toBeNull();
    for (const slug of GATED) expect(getHelpVideo(slug)).toBeNull();
  });

  it("the TOC groups never carry a coming_soon video and have the spec counts", () => {
    const groups = listHelpVideosByTopic();
    expect(groups.map((g) => g.videos.length)).toEqual([3, 5, 2, 2, 3]);
    const slugs = groups.flatMap((g) => g.videos.map((v) => v.slug));
    for (const slug of GATED) expect(slugs).not.toContain(slug);
    expect(listHelpTopics()).toHaveLength(5);
  });

  it("related lists never contain hidden videos, even when a hidden slug is listed", () => {
    const base = getHelpVideo("szamla-kiallitasa")!;
    const polluted = { ...base, related: [...base.related, ...GATED] };
    const related = getRelatedHelpVideos(polluted);
    expect(related.length).toBe(base.related.length);
    for (const v of related) expect(v.status).toBe("live");
    for (const v of ALL_HELP_VIDEOS.filter((x) => x.status === "live")) {
      for (const r of getRelatedHelpVideos(v)) expect(GATED).not.toContain(r.slug);
    }
  });
});

describe("findHelpForRoute", () => {
  it("returns the most important live match", () => {
    expect(findHelpForRoute("/invoices/new")?.slug).toBe("szamla-kiallitasa");
    expect(findHelpForRoute("/receipts/new")?.slug).toBe("nyugta-kiallitasa");
    expect(findHelpForRoute("/settings/api-keys")?.slug).toBe("api-kulcsok");
  });

  it("returns null when no live video covers the route", () => {
    expect(findHelpForRoute("/admin")).toBeNull();
  });
});

describe("helpers", () => {
  it("formatTimestamp", () => {
    expect(formatTimestamp(95)).toBe("1:35");
    expect(formatTimestamp(0)).toBe("0:00");
    expect(formatTimestamp(250)).toBe("4:10");
  });

  it("chapterAt picks the chapter at or before the time", () => {
    const v = getHelpVideo("szamla-kiallitasa")!;
    expect(chapterAt(v, 0)?.startSeconds).toBe(0);
    expect(chapterAt(v, 64)?.title.hu).toBe("Partner kiválasztása");
    expect(chapterAt(v, 65)?.title.hu).toBe("Tételek és áfa");
    expect(chapterAt(v, 9999)?.startSeconds).toBe(215);
  });

  it("pickText falls back from en to hu", () => {
    expect(pickText({ hu: "szia", en: "hi" }, "en")).toBe("hi");
    expect(pickText({ hu: "szia" }, "en")).toBe("szia");
    expect(pickText({ hu: "szia", en: "hi" }, "hu")).toBe("szia");
  });
});
