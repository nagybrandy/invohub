// components/assistant/cards/LookPreviewCard.tsx
// Before / after of a proposed invoice look. Read-only: writing happens only
// via the confirm card the assistant prepares next. "Full preview" is the
// user's own request to the existing sample-PDF route (nothing is written).
import * as React from "react";
import { ChevronRight, Eye, Palette } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { ChangeRow } from "@/components/assistant/cards/ChangeRow";
import { LookThumb } from "@/components/assistant/cards/LookThumb";
import { Notice } from "@/components/assistant/cards/Notice";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { LookPreviewCardData } from "@/lib/assistant/cards";
import { useIconColors } from "@/lib/theme/icon-colors";

export type LookPreviewCardProps = {
  card: LookPreviewCardData;
  /** Local PNG/JPEG copies by attachment id (kept in the browser, never sent). */
  logoUris?: Record<string, string>;
  /** Stored logo as a data URI for the "Now" side when it is PNG/JPEG. */
  storedLogoUri?: string;
  onFullPreview?: (proposed: Record<string, unknown>) => Promise<void> | void;
};

export function LookPreviewCard({ card, logoUris, storedLogoUri, onFullPreview }: LookPreviewCardProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  const uriFor = (s: LookPreviewCardData["before"]) =>
    s.logoSource === "attachment" && s.attachmentId ? logoUris?.[s.attachmentId] : s.logoSource === "stored" ? storedLogoUri : undefined;

  async function open() {
    if (!onFullPreview || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onFullPreview(card.proposed ?? {});
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <VStack className="gap-2.5 rounded-card border border-line bg-surface p-3.5" testID="assistant-look-preview">
      <CardHeader icon={Palette} title={t("assistant.look.previewTitle")} />
      <HStack className="items-center justify-center gap-2.5">
        <VStack className="items-center gap-1.5">
          <Text className="text-xs font-semibold text-muted-ink">{t("assistant.look.before")}</Text>
          <LookThumb snapshot={card.before} logoUri={uriFor(card.before)} testID="assistant-look-before" />
        </VStack>
        <Box className="pt-5">
          <ChevronRight size={18} color={icons.muted} />
        </Box>
        <VStack className="items-center gap-1.5">
          <Text className="text-xs font-semibold text-muted-ink">{t("assistant.look.after")}</Text>
          <LookThumb snapshot={card.after} logoUri={uriFor(card.after)} testID="assistant-look-after" />
        </VStack>
      </HStack>
      <Box>
        {card.changes.map((c) => (
          <ChangeRow key={c.field} change={c} />
        ))}
      </Box>
      <Notice tone="neutral">{t("assistant.look.previewNote")}</Notice>
      {failed ? (
        <Notice tone="err" accessibilityRole="alert">
          {t("assistant.look.fullPreviewFailed")}
        </Notice>
      ) : null}
      {onFullPreview ? (
        <Button
          variant="secondary"
          size="md"
          className="w-full phone:h-11"
          isDisabled={busy}
          accessibilityLabel={t("assistant.look.fullPreview")}
          testID="assistant-look-full-preview"
          onPress={() => void open()}
        >
          <Eye size={16} color={icons.primary} />
          <ButtonText>{t("assistant.look.fullPreview")}</ButtonText>
        </Button>
      ) : null}
    </VStack>
  );
}
