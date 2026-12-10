// components/help/HelpRelated.tsx
// Related videos. Hidden (coming_soon) entries are dropped by getRelatedHelpVideos.
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { HelpHeading } from "@/components/help/HelpHeading";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { formatTimestamp, getRelatedHelpVideos, pickText } from "@/lib/help";
import type { HelpLocale, HelpVideo } from "@/lib/help/types";
import { routes } from "@/lib/navigation";

export function HelpRelated({ video, locale }: { video: HelpVideo; locale: HelpLocale }) {
  const { t } = useTranslation();
  const related = getRelatedHelpVideos(video);
  if (related.length === 0) return null;
  return (
    <VStack testID="help-related" space="sm">
      <HelpHeading level={2} className="font-heading text-[17px] font-bold text-ink">{t("help.related")}</HelpHeading>
      <HStack className="flex-wrap gap-3">
        {related.map((item) => (
          <Pressable
            key={item.slug}
            testID={`help-related-${item.slug}`}
            accessibilityRole="link"
            onPress={() => router.push(routes.helpVideo(item.slug))}
            className="min-h-[44px] w-full tab:w-[calc(50%-6px)]"
          >
            <HStack space="md" className="items-center rounded-card border border-line bg-surface p-3">
              <Box className="h-[54px] w-24 items-center justify-center rounded-control bg-navy px-1">
                {item.videoUrl ? null : <Text className="text-[10px] font-bold text-navy-ink">{t("help.comingSoon")}</Text>}
              </Box>
              <VStack className="min-w-0 flex-1">
                <Text numberOfLines={2} className="text-sm font-semibold text-ink">
                  {pickText(item.title, locale)}
                </Text>
                <Text className="text-xs tabular-nums text-muted-ink">{formatTimestamp(item.durationSeconds)}</Text>
              </VStack>
            </HStack>
          </Pressable>
        ))}
      </HStack>
    </VStack>
  );
}
