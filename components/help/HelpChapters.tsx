// components/help/HelpChapters.tsx
// Chapter chips. Without a recording they are an outline: nothing is filled
// until a deep link (?t=) or a click selects a chapter, and clicking scrolls
// the transcript instead of seeking.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { chapterAt, formatTimestamp, pickText } from "@/lib/help";
import type { HelpLocale, HelpVideo } from "@/lib/help/types";

export type HelpChaptersProps = {
  video: HelpVideo;
  locale: HelpLocale;
  /** Seconds of the selected position (deep link or last click); undefined = none selected. */
  activeSeconds?: number;
  /** Placeholder phase: label the row "Miről lesz szó". */
  outline?: boolean;
  onSelect: (seconds: number) => void;
};

export function HelpChapters({ video, locale, activeSeconds, outline, onSelect }: HelpChaptersProps) {
  const { t } = useTranslation();
  const active = activeSeconds === undefined ? null : chapterAt(video, activeSeconds);
  return (
    <VStack space="xs">
      {outline ? <Text className="text-xs font-bold text-muted-ink">{t("help.chaptersOutline")}</Text> : null}
      <HStack className="flex-wrap gap-x-2 gap-y-1">
        {video.chapters.map((chapter) => {
          const selected = active?.id === chapter.id;
          const time = formatTimestamp(chapter.startSeconds);
          const title = pickText(chapter.title, locale);
          return (
            <Pressable
              key={chapter.id}
              testID={`help-chapter-${chapter.startSeconds}`}
              accessibilityRole="button"
              accessibilityLabel={t("help.chapterJump", { time, title })}
              accessibilityState={{ selected }}
              onPress={() => onSelect(chapter.startSeconds)}
              className="min-h-[44px] justify-center"
            >
              <Box
                className={`rounded-full border px-3 py-1.5 ${
                  selected ? "border-navy bg-navy" : "border-line-strong bg-surface"
                }`}
              >
                <Text className={`text-[13px] ${selected ? "text-white" : "text-ink"}`}>
                  <Text className={`tabular-nums ${selected ? "text-navy-ink" : "text-muted-ink"}`}>{time} </Text>
                  {title}
                </Text>
              </Box>
            </Pressable>
          );
        })}
      </HStack>
    </VStack>
  );
}
