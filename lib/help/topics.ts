// lib/help/topics.ts
import type { HelpTopic } from "@/lib/help/types";

export const HELP_TOPICS: HelpTopic[] = [
  { id: "getting-started", order: 1, title: { hu: "Első lépések", en: "Getting started" } },
  { id: "issuing", order: 2, title: { hu: "Bizonylatok kiállítása", en: "Issuing documents" } },
  { id: "corrections", order: 3, title: { hu: "Javítás és érvénytelenítés", en: "Corrections" } },
  { id: "sending", order: 4, title: { hu: "Küldés és áttekintés", en: "Sending and overview" } },
  { id: "data-team", order: 5, title: { hu: "Adatok és csapat", en: "Data and team" } },
];
