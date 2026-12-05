// lib/help/webvtt.ts
// Transcript -> WebVTT captions (wired as <track> in PR 2; tested now).
import { pickText } from "@/lib/help/text";
import type { HelpLocale, HelpTranscriptCue } from "@/lib/help/types";

function stamp(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.000`;
}

export function toWebVtt(cues: HelpTranscriptCue[], locale: HelpLocale, endSeconds: number): string {
  const blocks = cues.map((cue, i) => {
    const end = i + 1 < cues.length ? cues[i + 1].startSeconds : endSeconds;
    return `${stamp(cue.startSeconds)} --> ${stamp(end)}\n${pickText(cue.text, locale)}`;
  });
  return `WEBVTT\n\n${blocks.join("\n\n")}\n`;
}
