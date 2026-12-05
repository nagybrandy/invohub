// components/help/HelpToc.tsx
// The grouped table of contents (spec §5.3, board HelpDesktop): a navigation
// landmark, one heading per topic, the selected video marked aria-current.
// Content comes from listHelpVideosByTopic(), which never contains a
// coming_soon entry. In search mode rows with matches show a count pill and
// the rest are muted (still links).
import { router } from "expo-router";
import { Play } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { HelpHeading } from "@/components/help/HelpHeading";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { formatTimestamp, listHelpVideosByTopic, pickText } from "@/lib/help";
import type { HelpLocale } from "@/lib/help/types";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";

export type HelpTocProps = {
  locale: HelpLocale;
  selectedSlug?: string;
  /** Search mode: slug -> number of matches. Rows absent from the map are muted. */
  counts?: Record<string, number>;
  /** The search query, carried to the video page so matches stay highlighted. */
  query?: string;
  /** Called after navigating (the mobile sheet closes itself with it). */
  onNavigate?: () => void;
  /** Renders the "Ugrás a videóhoz" skip link as the first focusable item. */
  onSkip?: () => void;
};

export function HelpToc({ locale, selectedSlug, counts, query, onNavigate, onSkip }: HelpTocProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const searching = counts !== undefined;

  return (
    <Box role="navigation" aria-label={t("help.tocLabel")} testID="help-toc">
      <VStack space="md">
        {onSkip ? (
          <Pressable
            testID="help-skip-link"
            accessibilityRole="link"
            onPress={onSkip}
            className="h-0 w-0 overflow-hidden focus:h-11 focus:w-auto focus:justify-center focus:px-3"
          >
            <Text className="text-sm font-semibold text-primary">{t("help.skipToVideo")}</Text>
          </Pressable>
        ) : null}
        {listHelpVideosByTopic().map(({ topic, videos }) => (
          <VStack key={topic.id} testID={`help-toc-group-${topic.id}`}>
            <HelpHeading level={2} className="px-3 pb-1.5 pt-3 text-xs font-bold tracking-[0.04em] text-muted-ink">
              {pickText(topic.title, locale)}
            </HelpHeading>
            {videos.map((video) => {
              const selected = !searching && video.slug === selectedSlug;
              const count = counts?.[video.slug];
              const muted = searching && !count;
              return (
                <Pressable
                  key={video.slug}
                  testID={`help-toc-item-${video.slug}`}
                  accessibilityRole="link"
                  accessibilityState={{ selected }}
                  aria-current={selected ? "page" : undefined}
                  onPress={() => {
                    router.push(routes.helpVideo(video.slug, query ? { q: query } : undefined));
                    onNavigate?.();
                  }}
                  className={`min-h-[44px] flex-row items-center gap-2 rounded-control px-3 py-2 ${
                    selected ? "bg-primary-wash" : "data-[hover=true]:bg-neutral-wash"
                  }`}
                >
                  {selected ? <Play size={16} color={icons.primary} /> : null}
                  <Text
                    className={`min-w-0 flex-1 text-sm ${
                      selected ? "font-semibold text-navy" : muted ? "text-muted-ink" : count ? "font-semibold text-ink" : "text-ink"
                    }`}
                  >
                    {pickText(video.title, locale)}
                  </Text>
                  {searching && count ? (
                    <Box className="rounded-full bg-[#FFE9A8] px-2 py-0.5">
                      <Text className="text-xs font-semibold tabular-nums text-[#212325]">
                        {t("help.matchCount", { count })}
                      </Text>
                    </Box>
                  ) : !searching ? (
                    <Text className="text-xs tabular-nums text-muted-ink">{formatTimestamp(video.durationSeconds)}</Text>
                  ) : null}
                </Pressable>
              );
            })}
          </VStack>
        ))}
      </VStack>
    </Box>
  );
}
