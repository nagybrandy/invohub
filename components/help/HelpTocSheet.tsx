// components/help/HelpTocSheet.tsx
// Phone TOC: a bottom sheet (same pattern as MoreSheet) with a search field on
// top and the grouped list below. Search here is local to the sheet — it
// filters the list in place and never leaves the page; picking a row navigates
// and closes the sheet.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { HelpSearchField } from "@/components/help/HelpSearchField";
import { HelpToc } from "@/components/help/HelpToc";
import { Box } from "@/components/ui/box";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { MIN_HELP_QUERY_LENGTH, searchHelp } from "@/lib/help/search";
import type { HelpLocale } from "@/lib/help/types";

export function HelpTocSheet({
  open,
  onClose,
  locale,
  selectedSlug,
}: {
  open: boolean;
  onClose: () => void;
  locale: HelpLocale;
  selectedSlug?: string;
}) {
  const { t } = useTranslation();
  const [q, setQ] = React.useState("");
  const query = q.trim();
  const searched = React.useMemo(
    () => (query.length >= MIN_HELP_QUERY_LENGTH ? searchHelp(query, locale) : null),
    [query, locale],
  );
  const counts = searched
    ? Object.fromEntries(searched.results.map((r) => [r.video.slug, Math.max(1, r.hits.length + r.moreHits)]))
    : undefined;

  return (
    <Sheet open={open} onClose={onClose} title={t("help.tocSheetTitle")} presentation="sheet" testID="help-toc-sheet">
      <VStack space="md">
        <HelpSearchField value={q} onChangeText={setQ} onClear={() => setQ("")} />
        {searched ? (
          <Box role="status" accessibilityLiveRegion="polite">
            <Text className="text-xs text-muted-ink">
              {searched.results.length > 0
                ? t("help.resultsAnnounce", { count: searched.results.length })
                : t("help.noResultsAnnounce")}
            </Text>
          </Box>
        ) : null}
        <HelpToc locale={locale} selectedSlug={selectedSlug} counts={counts} query={searched ? query : undefined} onNavigate={onClose} />
      </VStack>
    </Sheet>
  );
}
