import fs from "fs";
import path from "path";
import { ALL_HELP_VIDEOS } from "@/lib/help/videos";
import { GATED_HELP_SLUGS } from "@/lib/help/gated";
import { HELP_TOPICS } from "@/lib/help/topics";
import { routes } from "@/lib/navigation";

const GATED = ["barion-fizetesi-link", "banki-kivonat-importalasa", "ai-asszisztens", "webshop-bovitmeny-beallitasa"];
const live = ALL_HELP_VIDEOS.filter((v) => v.status === "live");

function routePaths(): string[] {
  const out: string[] = [];
  for (const value of Object.values(routes)) {
    if (typeof value === "string") out.push(value);
  }
  return out;
}

describe("help content invariants", () => {
  it("bundles only the 15 live videos; coming_soon scripts are not in the client content", () => {
    expect(ALL_HELP_VIDEOS).toHaveLength(15);
    expect(ALL_HELP_VIDEOS.every((v) => v.status === "live")).toBe(true);
    expect(live).toHaveLength(15);
    for (const slug of GATED) {
      expect(ALL_HELP_VIDEOS.find((v) => v.slug === slug)).toBeUndefined();
    }
    const serialized = JSON.stringify(ALL_HELP_VIDEOS);
    for (const word of ["Barion", "WooCommerce", "camt.053", "AI asszisztens"]) {
      expect(serialized).not.toContain(word);
    }
  });

  it("keeps only the gated slugs (ids), and no source file for their scripts", () => {
    expect([...GATED_HELP_SLUGS].sort()).toEqual([...GATED].sort());
    expect(fs.existsSync(path.join(__dirname, "content-hidden.ts"))).toBe(false);
  });

  it("keeps ids, slugs and order unique and slugs URL-safe", () => {
    for (const key of ["id", "slug", "order"] as const) {
      const values = ALL_HELP_VIDEOS.map((v) => v[key]);
      expect(new Set(values).size).toBe(values.length);
    }
    for (const v of ALL_HELP_VIDEOS) expect(v.slug).toMatch(/^[a-z0-9-]+$/);
  });

  it("uses real topics and never ships a video URL or poster in PR 1", () => {
    const topicIds = HELP_TOPICS.map((t) => t.id);
    for (const v of ALL_HELP_VIDEOS) {
      expect(topicIds).toContain(v.topic);
      expect(v.videoUrl).toBeNull();
      expect(v.posterUrl).toBeNull();
    }
  });

  it("has well-formed chapters, cues, steps and related links", () => {
    const slugs = ALL_HELP_VIDEOS.map((v) => v.slug);
    for (const v of ALL_HELP_VIDEOS) {
      expect(v.chapters[0].startSeconds).toBe(0);
      v.chapters.forEach((c, i) => {
        expect(c.startSeconds).toBeLessThan(v.durationSeconds);
        if (i > 0) expect(c.startSeconds).toBeGreaterThan(v.chapters[i - 1].startSeconds);
      });
      v.transcript.forEach((c, i) => {
        if (i > 0) expect(c.startSeconds).toBeGreaterThanOrEqual(v.transcript[i - 1].startSeconds);
      });
      expect(v.steps.map((s) => s.n)).toEqual(v.steps.map((_, i) => i + 1));
      for (const r of v.related) expect(slugs).toContain(r);
    }
  });

  it("gives every live video enough substance", () => {
    for (const v of live) {
      expect(v.chapters.length).toBeGreaterThanOrEqual(3);
      expect(v.steps.length).toBeGreaterThanOrEqual(4);
      expect(v.transcript.length).toBeGreaterThan(0);
      expect(v.transcript.every((c) => c.text.hu.length > 0)).toBe(true);
      expect(v.keywords.length).toBeGreaterThanOrEqual(5);
      expect(v.title.en).toBeTruthy();
      expect(v.goal.en).toBeTruthy();
      for (const c of v.chapters) expect(c.title.en).toBeTruthy();
      for (const s of v.steps) expect(s.text.en).toBeTruthy();
    }
  });

  it("points every live video at an existing app route", () => {
    const paths = routePaths();
    for (const v of live) expect(paths).toContain(v.appRoute);
  });
});
