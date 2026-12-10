// lib/help/types.ts
// Content model of the Súgó / Videótár (docs/plans/2026-12-05-video-help-centre.md §2).

export type HelpLocale = "hu" | "en";

/** Text that exists in Hungarian and, once translated, in English. */
export type Localized = { hu: string; en?: string };

export type HelpTopicId = "getting-started" | "issuing" | "corrections" | "sending" | "data-team";

export type HelpTopic = {
  id: HelpTopicId;
  title: Localized;
  /** Position in the left table of contents. */
  order: number;
};

/**
 * "live": the feature is shipped; the video is listed, searchable and linkable.
 * "coming_soon": a script exists but the feature is not live. The entry is
 * filtered out of the TOC, search, related lists, HelpLink and the route
 * (not-found state). Nothing about it reaches the client UI.
 */
export type HelpFeatureStatus = "live" | "coming_soon";

export type HelpChapter = {
  id: string;
  title: Localized;
  startSeconds: number;
};

/** One transcript line. Doubles as a caption cue once a video exists. */
export type HelpTranscriptCue = {
  startSeconds: number;
  text: Localized;
};

export type HelpStep = {
  /** 1-based; rendered as the visible number. */
  n: number;
  text: Localized;
  atSeconds?: number;
};

export type HelpVideoHost = "youtube" | "mux" | "vimeo" | "file";

export type HelpVideo = {
  id: string;
  slug: string;
  /** Importance rank, 1 = most important. */
  order: number;
  topic: HelpTopicId;
  topicOrder: number;

  title: Localized;
  goal: Localized;
  audience: Localized;
  prerequisites: Localized[];

  durationSeconds: number;
  chapters: HelpChapter[];
  transcript: HelpTranscriptCue[];
  steps: HelpStep[];

  related: string[];
  keywords: string[];

  /** null = placeholder phase: poster + "Hamarosan" + the full text guide. */
  videoUrl: string | null;
  videoHost?: HelpVideoHost;
  posterUrl: string | null;

  appRoute: string;
  status: HelpFeatureStatus;
  /** ISO date the script was last checked against the shipped UI. */
  reviewedAt: string;
};
