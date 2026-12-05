// components/help/VideoPlayer.tsx
// The one switch between "no recording yet" and "recording exists" (spec §5).
// PR 1 ships only the placeholder: a navy poster with a "Hamarosan" pill, the
// title and a button that jumps to the written guide. It deliberately shows
// nothing that looks playable (no play button, no scrubber).
//
// Going live for a video is a content-only change: set `videoUrl` (and
// `videoHost`) on its entry in lib/help/content-*.ts. The `videoUrl` branch
// below is a stub until PR 2 picks the host.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { formatTimestamp, pickText } from "@/lib/help";
import type { HelpLocale, HelpVideo } from "@/lib/help/types";

export type VideoPlayerProps = {
  video: HelpVideo;
  locale: HelpLocale;
  /** Moves focus/scroll to the written steps (placeholder button). */
  onJumpToSteps: () => void;
  /** Smaller poster for phones (full-bleed 16:9). */
  compact?: boolean;
};

function PlaceholderPoster({ video, locale, onJumpToSteps, compact }: VideoPlayerProps) {
  const { t } = useTranslation();
  const title = pickText(video.title, locale);
  return (
    <Box
      testID="help-poster"
      className={`aspect-video w-full justify-between bg-navy ${compact ? "p-4" : "rounded-card p-6"}`}
    >
      <VStack space="sm" className="flex-1 items-center justify-center">
        <Box className="rounded-full bg-[#D9E7FF] px-3 py-1">
          <Text className="text-xs font-bold text-navy">{t("help.comingSoon")}</Text>
        </Box>
        <Heading className={`text-center font-heading font-bold text-white ${compact ? "text-lg" : "text-[28px]"}`}>
          {title}
        </Heading>
        <Text className={`text-center text-navy-ink ${compact ? "text-[13px]" : "text-[15px]"}`}>
          {compact ? t("help.posterTitleNoteShort") : t("help.posterTitleNote")}
        </Text>
        {compact ? null : (
          <Button testID="help-jump-to-steps" variant="secondary" onPress={onJumpToSteps} className="mt-1 h-11">
            <ButtonText className="text-navy">{t("help.jumpToSteps")} ↓</ButtonText>
          </Button>
        )}
      </VStack>
      {compact ? null : (
        <Text className="text-[13px] text-navy-ink">
          {t("help.plannedLength", { duration: formatTimestamp(video.durationSeconds) })}
        </Text>
      )}
    </Box>
  );
}

function VideoSurface({ video, locale }: { video: HelpVideo; locale: HelpLocale }) {
  // TODO(PR 2): render the chosen host here (<video controls> / privacy-friendly
  // embed / expo-video). Nothing is loaded from a third party in PR 1.
  return (
    <Box
      testID="help-video-surface"
      accessibilityLabel={pickText(video.title, locale)}
      className="aspect-video w-full rounded-card bg-navy"
    />
  );
}

export function VideoPlayer(props: VideoPlayerProps) {
  if (props.video.videoUrl) return <VideoSurface video={props.video} locale={props.locale} />;
  return <PlaceholderPoster {...props} />;
}
