// components/help/HelpTranscript.tsx
// The full text of the video, cue by cue. The cue at or before `currentSeconds`
// is marked aria-current and scrolled into view on web; matches of `query` are
// highlighted. Timestamps are real buttons ("Ugrás ide: 1:05 — …").
import * as React from "react";
import { Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { Highlighted } from "@/components/help/Highlighted";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { chapterAt, formatTimestamp, pickText } from "@/lib/help";
import { highlightQuery } from "@/lib/help/search";
import type { HelpLocale, HelpVideo } from "@/lib/help/types";

export type HelpTranscriptProps = {
  video: HelpVideo;
  locale: HelpLocale;
  currentSeconds?: number;
  query: string;
  onSeek: (seconds: number) => void;
};

export function HelpTranscript({ video, locale, currentSeconds, query, onSeek }: HelpTranscriptProps) {
  const { t } = useTranslation();
  const currentRef = React.useRef<unknown>(null);

  let currentIndex = -1;
  if (currentSeconds !== undefined) {
    video.transcript.forEach((cue, i) => {
      if (cue.startSeconds <= currentSeconds) currentIndex = i;
    });
  }

  React.useEffect(() => {
    if (currentIndex < 0 || Platform.OS !== "web") return;
    // No smooth scrolling: reduced-motion users must not get animation.
    (currentRef.current as { scrollIntoView?: (o: object) => void } | null)?.scrollIntoView?.({ block: "center", behavior: "auto" });
  }, [currentIndex, currentSeconds, video.slug]);

  return (
    <VStack testID="help-transcript" space="xs">
      {video.transcript.map((cue, i) => {
        const time = formatTimestamp(cue.startSeconds);
        const current = i === currentIndex;
        const title = pickText(chapterAt(video, cue.startSeconds)?.title ?? { hu: "" }, locale);
        return (
          <HStack
            key={cue.startSeconds}
            testID={`help-cue-${cue.startSeconds}`}
            aria-current={current ? "true" : undefined}
            ref={current ? (currentRef as React.Ref<never>) : undefined}
            space="sm"
            className={`items-start rounded-control px-2 py-1 ${current ? "bg-primary-wash" : ""}`}
          >
            <Pressable
              testID={`help-cue-button-${cue.startSeconds}`}
              accessibilityRole="button"
              accessibilityLabel={t("help.chapterJump", { time, title })}
              onPress={() => onSeek(cue.startSeconds)}
              className="min-h-[44px] w-12 justify-start pt-2"
            >
              <Text className="text-[13px] tabular-nums text-muted-ink">{time}</Text>
            </Pressable>
            <Box className="min-w-0 flex-1 pt-2">
              <Highlighted segments={highlightQuery(pickText(cue.text, locale), query)} className="text-sm leading-[21px] text-ink" />
            </Box>
          </HStack>
        );
      })}
    </VStack>
  );
}
