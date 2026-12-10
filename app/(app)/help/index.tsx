// app/(app)/help/index.tsx
// Súgó / Videótár: a searchable list of how-to videos grouped by topic on the
// left, the selected video on the right with its steps and transcript under
// it. Placeholders until the recordings exist (lib/help/videos.ts videoUrl).
import * as React from "react";
import { Pressable } from "react-native";
import { useTranslation } from "react-i18next";
import { CirclePlay } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { Input, InputField } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { StateView } from "@/components/layout/StateView";
import { HELP_GROUPS, HELP_VIDEOS, helpLang, helpVideoText, searchHelpVideos, type HelpVideo } from "@/lib/help/videos";
import { useIconColors } from "@/lib/theme/icon-colors";
import { useIsDesktop } from "@/lib/useIsDesktop";
import { type } from "@/lib/ui/type";

export default function HelpCentreScreen() {
  const { t, i18n } = useTranslation();
  const desktop = useIsDesktop();
  const icons = useIconColors();
  const [query, setQuery] = React.useState("");
  const [selectedId, setSelectedId] = React.useState(HELP_VIDEOS[0].id);
  const lang = helpLang(i18n.language);

  const results = searchHelpVideos(query, i18n.language);
  const selected: HelpVideo = results.find((v) => v.id === selectedId) ?? results[0] ?? HELP_VIDEOS[0];
  const text = helpVideoText(selected, i18n.language);

  const toc = (
    <Box testID="help-toc" className={`gap-3 ${desktop ? "w-[300px] shrink-0" : ""}`}>
      <Input>
        <InputField
          testID="help-search"
          value={query}
          onChangeText={setQuery}
          placeholder={t("help.searchPlaceholder")}
          accessibilityLabel={t("help.searchPlaceholder")}
        />
      </Input>
      {results.length === 0 ? (
        <StateView kind="empty" title={t("help.noResults")} />
      ) : (
        HELP_GROUPS.map((group) => {
          const items = results.filter((v) => v.group === group.id);
          if (items.length === 0) return null;
          return (
            <Box key={group.id} className="gap-1">
              <Text className={`${type.meta} font-semibold uppercase`}>{group.title[lang]}</Text>
              {items.map((video) => {
                const active = video.id === selected.id;
                return (
                  <Pressable
                    key={video.id}
                    testID={`help-item-${video.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSelectedId(video.id)}
                    className={`min-h-11 flex-row items-center gap-2 rounded-[8px] px-2 py-2 ${active ? "bg-primary-wash" : ""}`}
                  >
                    <CirclePlay size={16} color={active ? icons.primary : icons.muted} />
                    <Text className={`${type.body} ${active ? "font-semibold" : ""}`}>{video.title[lang]}</Text>
                  </Pressable>
                );
              })}
            </Box>
          );
        })
      )}
    </Box>
  );

  const detail = (
    <Box testID="help-detail" className="min-w-0 flex-1 gap-4">
      <Box
        testID="help-video-placeholder"
        className="aspect-video w-full items-center justify-center gap-2 rounded-card bg-neutral-wash"
      >
        <CirclePlay size={40} color={icons.muted} />
        <Text className={type.meta}>{t("help.videoSoon")}</Text>
      </Box>
      <Heading className="font-heading text-xl font-bold text-ink">{text.title}</Heading>
      <Text className={type.body}>{text.summary}</Text>
      <Box className="gap-2">
        <Text className={`${type.body} font-semibold`}>{t("help.stepsTitle")}</Text>
        {text.steps.map((step, i) => (
          <Box key={i} className="flex-row gap-2">
            <Text className={`${type.body} font-semibold`}>{`${i + 1}.`}</Text>
            <Text className={`${type.body} min-w-0 flex-1`}>{step}</Text>
          </Box>
        ))}
      </Box>
      <Box className="gap-1">
        <Text className={`${type.body} font-semibold`}>{t("help.transcriptTitle")}</Text>
        <Text testID="help-transcript" className={type.meta}>{text.transcript}</Text>
      </Box>
    </Box>
  );

  return (
    <ScreenLayout header={<PageHeader title={t("help.title")} subtitle={t("help.lead")} />}>
      {desktop ? (
        <Box className="flex-row items-start gap-6">
          {toc}
          {detail}
        </Box>
      ) : (
        <Box className="gap-6">
          {toc}
          {detail}
        </Box>
      )}
    </ScreenLayout>
  );
}
