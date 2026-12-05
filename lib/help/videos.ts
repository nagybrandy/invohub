// lib/help/videos.ts
// The bundled content set: the 15 live videos only. Scripts for features that
// are not live yet are deliberately NOT in the app (see lib/help/gated.ts).
// lib/help/index.ts still filters by status as a second line of defence.
import { CORE_VIDEOS } from "@/lib/help/content-core";
import { MORE_VIDEOS } from "@/lib/help/content-more";
import type { HelpVideo } from "@/lib/help/types";

export const ALL_HELP_VIDEOS: HelpVideo[] = [...CORE_VIDEOS, ...MORE_VIDEOS];
