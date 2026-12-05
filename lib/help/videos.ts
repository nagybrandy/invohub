// lib/help/videos.ts
// The whole content set: 15 live videos + 4 prepared, hidden entries.
// Screens and search must go through lib/help/index.ts, which filters out
// every "coming_soon" entry; only tests read ALL_HELP_VIDEOS directly.
import { CORE_VIDEOS } from "@/lib/help/content-core";
import { HIDDEN_VIDEOS } from "@/lib/help/content-hidden";
import { MORE_VIDEOS } from "@/lib/help/content-more";
import type { HelpVideo } from "@/lib/help/types";

export const ALL_HELP_VIDEOS: HelpVideo[] = [...CORE_VIDEOS, ...MORE_VIDEOS, ...HIDDEN_VIDEOS];
