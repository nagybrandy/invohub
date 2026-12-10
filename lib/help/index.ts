// lib/help/index.ts
// The only API screens and other modules use to read help content. Every
// selector here drops `coming_soon` entries, so an unshipped feature can never
// surface in the TOC, search, related links, HelpLink or a route.
import { HELP_TOPICS } from "@/lib/help/topics";
import type { HelpChapter, HelpTopic, HelpVideo } from "@/lib/help/types";
import { ALL_HELP_VIDEOS } from "@/lib/help/videos";

export type { HelpLocale, HelpTopic, HelpVideo, Localized } from "@/lib/help/types";
export { toWebVtt } from "@/lib/help/webvtt";
export { pickText } from "@/lib/help/text";


/** Live videos only, by importance. */
export function listHelpVideos(): HelpVideo[] {
  return ALL_HELP_VIDEOS.filter((v) => v.status === "live").sort((a, b) => a.order - b.order);
}

/** Topics that have at least one live video. */
export function listHelpTopics(): HelpTopic[] {
  const used = new Set(listHelpVideos().map((v) => v.topic));
  return HELP_TOPICS.filter((t) => used.has(t.id)).sort((a, b) => a.order - b.order);
}

export function listHelpVideosByTopic(): { topic: HelpTopic; videos: HelpVideo[] }[] {
  const videos = listHelpVideos();
  return listHelpTopics().map((topic) => ({
    topic,
    videos: videos.filter((v) => v.topic === topic.id).sort((a, b) => a.topicOrder - b.topicOrder),
  }));
}

/** null for unknown slugs AND for coming_soon entries. */
export function getHelpVideo(slug: string): HelpVideo | null {
  return listHelpVideos().find((v) => v.slug === slug) ?? null;
}

export function getRelatedHelpVideos(video: HelpVideo): HelpVideo[] {
  return video.related.map((slug) => getHelpVideo(slug)).filter((v): v is HelpVideo => v !== null);
}

/** Exact appRoute match, live only, most important first. */
export function findHelpForRoute(pathname: string): HelpVideo | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  return listHelpVideos().find((v) => v.appRoute === path) ?? null;
}

/** 95 -> "1:35". */
export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** The chapter that contains `seconds` (the last one starting at or before it). */
export function chapterAt(video: HelpVideo, seconds: number): HelpChapter | null {
  let found: HelpChapter | null = null;
  for (const chapter of video.chapters) {
    if (chapter.startSeconds <= seconds) found = chapter;
  }
  return found;
}
