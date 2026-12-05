// components/help/HelpSearchResults.tsx
// Search results grouped by video (spec §4.5, board HelpSearch), the
// "similar" heading for the OR fallback, and the no-results state. The empty
// state returns early (no FlatList / ListEmptyComponent) and shows the contact
// link only when EXPO_PUBLIC_SUPPORT_EMAIL is configured — never an invented address.
import { router } from "expo-router";
import { Linking } from "react-native";
import { SearchX } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Highlighted } from "@/components/help/Highlighted";
import { StateView } from "@/components/layout/StateView";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { formatTimestamp, getHelpVideo, listHelpTopics, pickText } from "@/lib/help";
import type { HelpHitKind, HelpSearchResult } from "@/lib/help/search";
import type { HelpLocale } from "@/lib/help/types";
import { routes } from "@/lib/navigation";
import { getSupportEmail } from "@/lib/support-email";

const COMMON_TOPIC_SLUGS = [
  "szamla-kiallitasa",
  "nyugta-kiallitasa",
  "sztorno-szamla",
  "nav-online-szamla-bekotese",
  "email-kuldes-es-emlekeztetok",
];

const KIND_KEY: Record<HelpHitKind, string> = {
  chapter: "help.kindChapter",
  step: "help.kindStep",
  transcript: "help.kindTranscript",
};

export type HelpSearchResultsProps = {
  results: HelpSearchResult[];
  /** false = OR fallback ("similar"). */
  exact: boolean;
  query: string;
  locale: HelpLocale;
};

function NoResults({ query, locale }: { query: string; locale: HelpLocale }) {
  const { t } = useTranslation();
  const email = getSupportEmail();
  const chips = COMMON_TOPIC_SLUGS.map((slug) => getHelpVideo(slug)).filter((v) => v !== null);
  return (
    <StateView
      kind="empty"
      icon={SearchX}
      title={t("help.noResultsTitle", { q: query })}
      description={t("help.noResultsText")}
      action={
        <VStack space="md" className="items-center">
          <Box role="status" className="h-0 w-0 overflow-hidden" accessibilityLiveRegion="polite">
            <Text>{t("help.noResultsAnnounce")}</Text>
          </Box>
          <Text className="text-xs font-bold text-muted-ink">{t("help.commonTopics")}</Text>
          <HStack className="flex-wrap justify-center gap-2">
            {chips.map((video) => (
              <Pressable
                key={video.slug}
                testID={`help-topic-chip-${video.slug}`}
                accessibilityRole="link"
                onPress={() => router.push(routes.helpVideo(video.slug))}
                className="min-h-[44px] justify-center"
              >
                <Box className="rounded-full border border-line-strong bg-surface px-3 py-1.5">
                  <Text className="text-[13px] text-ink">{pickText(video.title, locale)}</Text>
                </Box>
              </Pressable>
            ))}
          </HStack>
          {email ? (
            <Pressable
              testID="help-contact-link"
              accessibilityRole="link"
              onPress={() => {
                void Linking.openURL(`mailto:${email}`);
              }}
              className="min-h-[44px] justify-center"
            >
              <Text className="text-sm font-semibold text-primary">{t("help.contactUs")}</Text>
            </Pressable>
          ) : null}
        </VStack>
      }
    />
  );
}

export function HelpSearchResults({ results, exact, query, locale }: HelpSearchResultsProps) {
  const { t } = useTranslation();
  const topicTitles = new Map(listHelpTopics().map((topic) => [topic.id, pickText(topic.title, locale)]));

  if (results.length === 0) return <NoResults query={query} locale={locale} />;

  return (
    <VStack testID="help-results" space="md">
      <VStack space="xs">
        <Text role="status" testID="help-results-status" className="text-[15px] text-ink">
          {exact ? t("help.resultsCount", { count: results.length, q: query }) : t("help.similarHeading", { q: query })}
        </Text>
        <Text className="text-[13px] text-muted-ink">{t("help.searchAccentHint")}</Text>
      </VStack>
      {results.map((result) => (
        <VStack
          key={result.video.slug}
          testID={`help-result-card-${result.video.slug}`}
          space="xs"
          className="rounded-card border border-line bg-surface p-5"
        >
          <Text className="text-xs text-muted-ink">{topicTitles.get(result.video.topic)}</Text>
          <Pressable
            testID={`help-result-title-${result.video.slug}`}
            accessibilityRole="link"
            onPress={() => router.push(routes.helpVideo(result.video.slug, { q: query }))}
            className="min-h-[44px] justify-center"
          >
            <HStack space="sm" className="flex-wrap items-center">
              <Highlighted segments={result.titleSegments} className="font-heading text-[17px] font-bold text-navy" />
              <Text className="text-xs tabular-nums text-muted-ink">{formatTimestamp(result.video.durationSeconds)}</Text>
            </HStack>
          </Pressable>
          {result.matchedKeyword ? (
            <Text className="text-[13px] text-muted-ink">{t("help.matchedKeyword", { keyword: result.matchedKeyword })}</Text>
          ) : null}
          {result.hits.map((hit, i) => (
            <Pressable
              key={`${hit.kind}-${hit.atSeconds ?? "start"}-${i}`}
              testID={`help-hit-${result.video.slug}-${i}`}
              accessibilityRole="link"
              onPress={() =>
                router.push(routes.helpVideo(result.video.slug, { t: hit.atSeconds ?? undefined, q: query }))
              }
              className="min-h-[44px] flex-row items-start gap-3 py-2"
            >
              <Box className="w-11 items-center rounded-control bg-neutral-wash px-1 py-0.5">
                <Text className="text-xs font-bold tabular-nums text-ink">
                  {hit.atSeconds === null ? "—" : formatTimestamp(hit.atSeconds)}
                </Text>
              </Box>
              <Text className="w-14 text-xs text-muted-ink">{t(KIND_KEY[hit.kind])}</Text>
              <Highlighted segments={hit.segments} className="min-w-0 flex-1 text-sm text-ink" />
            </Pressable>
          ))}
          {result.moreHits > 0 ? (
            <Pressable
              testID={`help-more-${result.video.slug}`}
              accessibilityRole="link"
              onPress={() => router.push(routes.helpVideo(result.video.slug, { q: query }))}
              className="min-h-[44px] justify-center"
            >
              <Text className="text-[13px] font-semibold text-primary">{t("help.moreHits", { count: result.moreHits })}</Text>
            </Pressable>
          ) : null}
        </VStack>
      ))}
    </VStack>
  );
}
