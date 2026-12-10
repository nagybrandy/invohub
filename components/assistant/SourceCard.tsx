// components/assistant/SourceCard.tsx
// Under an assistant answer that cites the DigitalConto FAQ (spec §6.5). Everything shown
// comes from the server-built `sources` (titles and links are never model text). The
// disclaimer is decided by entry metadata, not by the model.
// TODO(lawyer): the disclaimer wording lives in assistant.faq.disclaimer (hu/en).
import { ExternalLink, BookOpen } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Linking } from "react-native";
import { Notice } from "@/components/assistant/cards/Notice";
import type { FaqSource } from "@/hooks/useAssistant";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useIconColors } from "@/lib/theme/icon-colors";

export type SourceCardProps = { sources: FaqSource[]; disclaimer?: "tax" };

function open(url: string) {
  // Plain navigation, no parameters. On web this opens a new tab with noopener.
  void Linking.openURL(url);
}

export function SourceCard({ sources, disclaimer }: SourceCardProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  if (sources.length === 0 && !disclaimer) return null;
  const [first, ...rest] = sources;

  return (
    <VStack className="gap-2 self-stretch">
      {first ? (
        <VStack testID="faq-source-card" className="gap-1.5 rounded-control border border-line bg-surface p-3">
          <HStack className="items-center gap-1.5">
            <BookOpen size={14} color={icons.muted} />
            <Text className="text-xs font-semibold text-muted-ink">{t("assistant.faq.sourceLabel")}</Text>
          </HStack>
          <Pressable
            testID={`faq-source-link-${first.id}`}
            accessibilityRole="link"
            accessibilityLabel={`${first.question} (${t("assistant.faq.openFaq")})`}
            onPress={() => open(first.url)}
            className="min-h-[44px] flex-row items-center gap-2 py-1 web:focus-visible:outline web:focus-visible:outline-2 web:focus-visible:outline-primary"
          >
            <Text className="min-w-0 flex-1 text-sm font-medium text-primary">{first.question}</Text>
            <ExternalLink size={14} color={icons.primary} />
          </Pressable>
          <Text className="text-xs text-muted-ink">
            {first.sectionTitle} · {t("assistant.faq.updated", { date: first.fetchedAt.slice(0, 10) })}
          </Text>
          {rest.length > 0 ? (
            <VStack className="gap-1 border-t border-line pt-2">
              <Text className="text-xs font-semibold text-muted-ink">{t("assistant.faq.moreSources")}</Text>
              {rest.map((s) => (
                <Pressable
                  key={s.id}
                  testID={`faq-source-link-${s.id}`}
                  accessibilityRole="link"
                  accessibilityLabel={`${s.question} (${t("assistant.faq.openFaq")})`}
                  onPress={() => open(s.url)}
                  className="min-h-[40px] flex-row items-center gap-2"
                >
                  <Text className="min-w-0 flex-1 text-[13px] text-primary">{s.question}</Text>
                  <ExternalLink size={12} color={icons.primary} />
                </Pressable>
              ))}
            </VStack>
          ) : null}
        </VStack>
      ) : null}
      {disclaimer === "tax" ? (
        <Box testID="faq-disclaimer">
          <Notice tone="warn">{t("assistant.faq.disclaimer")}</Notice>
        </Box>
      ) : null}
    </VStack>
  );
}
