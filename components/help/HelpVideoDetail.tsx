// components/help/HelpVideoDetail.tsx
// The right-hand pane of one video: player/poster, title row, chapters, the
// written guide and the transcript, related videos. `compact` is the phone
// layout (full-bleed poster, Lépések | Átirat segmented control).
import * as React from "react";
import { Platform } from "react-native";
import { router, type Href } from "expo-router";
import { Info, Link2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { HelpChapters } from "@/components/help/HelpChapters";
import { HelpRelated } from "@/components/help/HelpRelated";
import { HELP_STEPS_HEADING_ID, HelpSteps } from "@/components/help/HelpSteps";
import { HelpTranscript } from "@/components/help/HelpTranscript";
import { VideoPlayer } from "@/components/help/VideoPlayer";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { formatTimestamp, pickText } from "@/lib/help";
import type { HelpLocale, HelpVideo } from "@/lib/help/types";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";

type Props = {
  video: HelpVideo;
  locale: HelpLocale;
  /** Search term to keep highlighted in steps and transcript. */
  query: string;
  /** Deep-link position (?t=), whole seconds. */
  initialSeconds?: number;
  compact?: boolean;
};

function focusSteps() {
  // Web only: move focus to the steps heading (spec §5.1). Native: no-op for now.
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const el = document.getElementById(HELP_STEPS_HEADING_ID);
  if (!el) return;
  el.setAttribute("tabindex", "-1");
  el.scrollIntoView?.({ block: "start", behavior: "auto" });
  el.focus?.();
}

function formatReviewed(iso: string): string {
  return `${iso.replace(/-/g, ". ")}.`;
}

export function HelpVideoDetail({ video, locale, query, initialSeconds, compact = false }: Props) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const [at, setAt] = React.useState<number | undefined>(initialSeconds);
  const [tab, setTab] = React.useState<"steps" | "transcript">("steps");

  React.useEffect(() => {
    setAt(initialSeconds);
    // A deep link to a moment opens the transcript on phones.
    if (initialSeconds !== undefined) setTab("transcript");
  }, [video.slug, initialSeconds]);

  const placeholder = video.videoUrl === null;
  const duration = formatTimestamp(video.durationSeconds);
  const meta = [
    placeholder ? t("help.plannedLength", { duration }) : duration,
    t("help.chaptersCount", { count: video.chapters.length }),
    placeholder ? t("help.textGuide") : t("help.updated", { date: formatReviewed(video.reviewedAt) }),
  ].join(" · ");

  const copyLink = () => {
    if (Platform.OS !== "web" || typeof navigator === "undefined") return;
    void navigator.clipboard?.writeText(`${window.location.origin}/help/${video.slug}`);
  };

  const openInApp = (
    <Button testID="help-open-in-app" variant="outline" onPress={() => router.push(video.appRoute as Href)} className={compact ? "w-full" : ""}>
      <ButtonText>{t("help.openInApp")}</ButtonText>
    </Button>
  );

  const transcript = (
    <HelpTranscript video={video} locale={locale} currentSeconds={at} query={query} onSeek={setAt} />
  );

  return (
    <VStack testID="help-video-detail" space="lg" className={compact ? "-mx-4" : ""}>
      <VideoPlayer video={video} locale={locale} onJumpToSteps={focusSteps} compact={compact} />

      <VStack space="md" className={compact ? "px-4" : ""}>
        <HStack className="flex-wrap items-start justify-between gap-3">
          <VStack space="xs" className="min-w-0 flex-1">
            <Heading className={`font-heading font-bold text-ink ${compact ? "text-xl" : "text-[22px]"}`}>
              {pickText(video.title, locale)}
            </Heading>
            <Text className="text-[13px] text-muted-ink">{meta}</Text>
            {compact ? null : <Text className="text-[15px] text-ink">{pickText(video.goal, locale)}</Text>}
          </VStack>
          {compact ? null : (
            <HStack space="sm" className="items-center">
              {openInApp}
              {Platform.OS === "web" ? (
                <Pressable
                  testID="help-copy-link"
                  accessibilityRole="button"
                  accessibilityLabel={t("help.copyLink")}
                  onPress={copyLink}
                  className="h-11 w-11 items-center justify-center rounded-control border border-line-strong bg-surface"
                >
                  <Link2 size={18} color={icons.muted} />
                </Pressable>
              ) : null}
            </HStack>
          )}
        </HStack>
        {compact ? openInApp : null}

        <HelpChapters video={video} locale={locale} activeSeconds={at} outline={placeholder} onSelect={setAt} />

        {placeholder ? (
          <HStack space="sm" className="items-start rounded-control bg-neutral-wash p-3">
            <Info size={16} color={icons.muted} />
            <Text className="min-w-0 flex-1 text-[13px] text-ink">{t("help.noVideoNotice")}</Text>
          </HStack>
        ) : null}

        {compact ? (
          <VStack space="md">
            <SegmentedControl
              fullWidth
              value={tab}
              onChange={setTab}
              options={[
                { value: "steps", label: t("help.segSteps"), testID: "help-segment-steps" },
                { value: "transcript", label: t("help.segTranscript"), testID: "help-segment-transcript" },
              ]}
            />
            <Box className="rounded-card border border-line bg-surface p-4">
              {tab === "steps" ? <HelpSteps video={video} locale={locale} query={query} hideHeading /> : transcript}
            </Box>
          </VStack>
        ) : (
          <HStack space="lg" className="flex-wrap items-start">
            <Box className="min-w-[320px] flex-[3] rounded-card border border-line bg-surface p-6">
              <HelpSteps video={video} locale={locale} query={query} />
            </Box>
            <VStack space="sm" className="min-w-[280px] flex-[2] rounded-card border border-line bg-surface p-6">
              <Heading className="font-heading text-[17px] font-bold text-ink">{t("help.transcript")}</Heading>
              {transcript}
            </VStack>
          </HStack>
        )}

        <HelpRelated video={video} locale={locale} />
      </VStack>
    </VStack>
  );
}
