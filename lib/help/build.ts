// lib/help/build.ts
// Tiny authoring helpers for the content files, so a script reads like the
// spec table: `ch("1:05", "Tételek és áfa", "Items and VAT")`.
import type { HelpChapter, HelpStep, HelpTranscriptCue, HelpVideo } from "@/lib/help/types";

type VideoInput = Omit<HelpVideo, "videoUrl" | "posterUrl" | "reviewedAt" | "durationSeconds"> & {
  /** Planned length, "m:ss". */
  duration: string;
};

/** PR 1: no recording exists yet, so every entry is a placeholder (videoUrl: null). */
export function defineVideo({ duration, ...rest }: VideoInput): HelpVideo {
  return {
    ...rest,
    durationSeconds: ts(duration),
    videoUrl: null,
    posterUrl: null,
    reviewedAt: "2026-12-05",
  };
}

/** "1:35" -> 95. Throws on a malformed value so a typo fails the content tests loudly. */
export function ts(value: string): number {
  const match = /^(\d+):([0-5]\d)$/.exec(value);
  if (!match) throw new Error(`Bad help timestamp: ${value}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export function ch(start: string, hu: string, en?: string): HelpChapter {
  return { id: `c${ts(start)}`, startSeconds: ts(start), title: { hu, en } };
}

export function cue(start: string, hu: string, en?: string): HelpTranscriptCue {
  return { startSeconds: ts(start), text: { hu, en } };
}

const plain = (text: string) => text.replace(/\*\*/g, "");

/** Numbers the steps 1..n in order. Each entry is [hu, en, atSeconds?]; `**bold**` markers are stripped. */
export function steps(...items: Array<[hu: string, en?: string, at?: string]>): HelpStep[] {
  return items.map(([hu, en, at], i) => ({
    n: i + 1,
    text: { hu: plain(hu), en: en === undefined ? undefined : plain(en) },
    ...(at ? { atSeconds: ts(at) } : {}),
  }));
}
