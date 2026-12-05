// components/assistant/cards/InvoiceDraftCard.tsx
// A saved DRAFT the assistant prepared. The only action is opening it in the
// composer: issuing, sending and NAV submission stay with the user there.
// The button is secondary on purpose: opening is not the irreversible step.
import { ExternalLink, FileText } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { DraftCardData } from "@/lib/assistant/cards";
import { formatDateOnly } from "@/lib/dates/format";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { InvoiceCurrency } from "@/lib/invoices/types";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";

export type InvoiceDraftCardProps = {
  card: DraftCardData;
  onOpen: (invoiceId: string) => void;
};

export function InvoiceDraftCard({ card, onOpen }: InvoiceDraftCardProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  return (
    <VStack className="gap-2.5 rounded-card border border-line bg-surface p-3.5" testID="assistant-draft-card">
      <HStack className="items-center gap-2.5">
        <Box className="h-7 w-7 items-center justify-center rounded-full bg-neutral-wash">
          <FileText size={16} color={icons.muted} />
        </Box>
        <Text className="rounded-pill bg-neutral-wash px-2 py-[3px] text-xs font-semibold text-muted-ink">
          {t(`assistant.draft.type.${card.documentType}`)}
        </Text>
        <Box className="flex-1" />
        <Text className="text-xs text-muted-ink">{t("assistant.draft.lines", { count: card.lineCount })}</Text>
      </HStack>
      <HStack className="items-end justify-between gap-3">
        <VStack className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-semibold text-ink">{card.clientName}</Text>
          <Text className="text-[13px] text-muted-ink">{t("assistant.draft.due", { date: formatDateOnly(card.dueDate) })}</Text>
        </VStack>
        <Text className={`text-xl font-bold text-ink ${type.money}`}>
          {formatCurrency(card.gross, card.currency as InvoiceCurrency)}
        </Text>
      </HStack>
      <Button
        variant="secondary"
        size="md"
        className="w-full phone:h-11"
        accessibilityLabel={t("assistant.draft.open")}
        testID="assistant-draft-open"
        onPress={() => onOpen(card.id)}
      >
        <ExternalLink size={16} color={icons.primary} />
        <ButtonText>{t("assistant.draft.open")}</ButtonText>
      </Button>
    </VStack>
  );
}
