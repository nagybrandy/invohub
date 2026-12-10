// components/help/HelpScreen.tsx
// Súgó / Videótár (docs/plans/2026-12-05-video-help-centre.md §1, §5, §6).
// Desktop (>= 768): search + a 300px TOC beside the selected video (the first
// by importance on /help) or the search results. Phone: /help is the grouped
// list; a video page has a topic select that opens the TOC sheet.
// Every state that has nothing to list returns early — no ListEmptyComponent.
import * as React from "react";
import { router } from "expo-router";
import { ChevronDown, CircleHelp } from "lucide-react-native";
import { useWindowDimensions } from "react-native";
import { useTranslation } from "react-i18next";
import { focusNode } from "@/components/help/focus";
import { HelpSearchField } from "@/components/help/HelpSearchField";
import { HelpSearchResults } from "@/components/help/HelpSearchResults";
import { HelpToc } from "@/components/help/HelpToc";
import { HelpTocSheet } from "@/components/help/HelpTocSheet";
import { HelpVideoDetail } from "@/components/help/HelpVideoDetail";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { StateView } from "@/components/layout/StateView";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useHelpSearch } from "@/hooks/useHelpSearch";
import { getHelpVideo, listHelpTopics, listHelpVideos, pickText } from "@/lib/help";
import { routes } from "@/lib/navigation";
import { LAYOUT } from "@/lib/theme/layout";
import { useIconColors } from "@/lib/theme/icon-colors";


export type HelpScreenProps = {
  /** From /help/[slug]; undefined on /help. */
  slug?: string;
  /** `?t=` — seconds into the video / transcript (a string from the URL). */
  t?: string;
};

/** The t parameter as whole seconds clamped to [0, max]; empty or non-numeric is absent. */
export function parseSeconds(raw: string | undefined, max: number): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(0, Math.floor(n)));
}

export function HelpScreen({ slug, t: rawT }: HelpScreenProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const { width } = useWindowDimensions();
  // The apps phone breakpoint (LAYOUT.phoneMax, 700): wider is the two-pane layout.
  const desktop = width > LAYOUT.phoneMax;
  const detailRef = React.useRef<unknown>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const search = useHelpSearch({ navigateOnSearch: Boolean(slug) });
  const { locale } = search;

  const requested = slug ? getHelpVideo(slug) : null;
  const video = slug ? requested : desktop ? listHelpVideos()[0] : null;
  const showResults = !slug && search.active;

  const counts = React.useMemo(
    () =>
      showResults && search.results.length > 0
        ? Object.fromEntries(search.results.map((r) => [r.video.slug, Math.max(1, r.hits.length + r.moreHits)]))
        : undefined,
    [showResults, search.results],
  );

  const topicTitle = video ? pickText(listHelpTopics().find((topic) => topic.id === video.topic)?.title ?? { hu: "" }, locale) : "";

  const breadcrumb = slug && video
    ? [
        { label: t("help.breadcrumbRoot"), href: routes.help },
        { label: topicTitle },
        { label: pickText(video.title, locale) },
      ]
    : undefined;

  // The page title is the h1 on /help; on a video page the video title is.
  const header = (
    <PageHeader
      title={slug && video ? pickText(video.title, locale) : t("help.title")}
      subtitle={slug && video ? pickText(video.goal, locale) : t("help.lead")}
      breadcrumb={breadcrumb}
    />
  );

  // Unknown slug and every coming_soon slug: the same not-found state, no titles leaked.
  if (slug && !requested) {
    return (
      <ScreenLayout header={header}>
        <StateView
          kind="empty"
          icon={CircleHelp}
          title={t("help.notFoundTitle")}
          description={t("help.notFoundText")}
          action={
            <Button testID="help-not-found-back" variant="outline" onPress={() => router.push(routes.help)}>
              <ButtonText>{t("help.backToHelp")}</ButtonText>
            </Button>
          }
        />
      </ScreenLayout>
    );
  }

  const searchBox = (
    <VStack space="xs" className={desktop ? "max-w-[400px]" : "w-full"}>
      <HelpSearchField value={search.input} onChangeText={search.setInput} onClear={search.clear} />
      {search.tooShort ? <Text className="text-xs text-muted-ink">{t("help.searchMinChars")}</Text> : null}
    </VStack>
  );

  const results = showResults ? (
    <HelpSearchResults results={search.results} exact={search.exact} query={search.query} locale={locale} />
  ) : null;

  if (!desktop) {
    // Phone: /help is the list (or the results); a video page is the detail + TOC select.
    if (!video) {
      return (
        <ScreenLayout header={header}>
          <VStack space="md">
            {searchBox}
            {results ?? <HelpToc locale={locale} />}
          </VStack>
        </ScreenLayout>
      );
    }
    return (
      <ScreenLayout header={header}>
        <VStack space="md">
          <Pressable
            testID="help-toc-toggle"
            accessibilityRole="button"
            accessibilityLabel={t("help.tocButton")}
            aria-haspopup="dialog"
            onPress={() => setSheetOpen(true)}
            className="min-h-[48px] flex-row items-center gap-2 rounded-control border border-line-strong bg-surface px-3 py-2"
          >
            <VStack className="min-w-0 flex-1">
              <Text numberOfLines={1} className="text-xs text-muted-ink">
                {topicTitle}
              </Text>
              <Text numberOfLines={1} className="text-sm font-semibold text-ink">
                {pickText(video.title, locale)}
              </Text>
            </VStack>
            <ChevronDown size={18} color={icons.muted} />
          </Pressable>
          <HelpVideoDetail video={video} locale={locale} query={search.query} initialSeconds={parseSeconds(rawT, video.durationSeconds)} compact />
        </VStack>
        <HelpTocSheet open={sheetOpen} onClose={() => setSheetOpen(false)} locale={locale} selectedSlug={video.slug} />
      </ScreenLayout>
    );
  }

  return (
    <ScreenLayout header={header} width="content">
      <VStack space="md">
        {searchBox}
        <HStack space="lg" className="items-start">
          <Box className="w-[300px] shrink-0 rounded-card border border-line bg-surface p-3">
            <HelpToc
              locale={locale}
              selectedSlug={showResults ? undefined : video?.slug}
              counts={counts}
              query={showResults ? search.query : undefined}
              onSkip={!showResults && video ? () => focusNode(detailRef.current) : undefined}
            />
          </Box>
          <Box className="min-w-0 flex-1">
            {results ??
              (video ? (
                <HelpVideoDetail
                  key={video.slug}
                  video={video}
                  locale={locale}
                  query={search.query}
                  initialSeconds={parseSeconds(rawT, video.durationSeconds)}
                  containerRef={detailRef}
                />
              ) : null)}
          </Box>
        </HStack>
      </VStack>
    </ScreenLayout>
  );
}
