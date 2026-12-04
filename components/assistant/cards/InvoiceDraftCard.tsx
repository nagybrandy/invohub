// components/assistant/cards/InvoiceDraftCard.tsx
// A saved DRAFT the assistant prepared. The only action is opening it in the
// composer: issuing, sending and NAV submission stay with the user there.
import { useTranslation } from "react-i18next";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { DraftCardData } from "@/lib/assistant/cards";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { InvoiceCurrency } from "@/lib/invoices/types";

export type InvoiceDraftCardProps = {
  card: DraftCardData;
  onOpen: (invoiceId: string) => void;
};

export function InvoiceDraftCard({ card, onOpen }: InvoiceDraftCardProps) {
  const { t } = useTranslation();
  return (
    <VStack className="gap-2 rounded-card border border-line bg-surface p-3" testID="assistant-draft-card">
      <Text className="text-xs font-semibold text-muted-ink">{t(`assistant.draft.type.${card.documentType}`)}</Text>
      <Text className="text-base font-semibold text-ink">{card.clientName}</Text>
      <HStack className="flex-wrap items-center justify-between gap-2">
        <Text className="text-sm text-ink">{formatCurrency(card.gross, card.currency as InvoiceCurrency)}</Text>
        <Text className="text-xs text-muted-ink">{t("assistant.draft.due", { date: card.dueDate })}</Text>
      </HStack>
      <Text className="text-xs text-muted-ink">{t("assistant.draft.lines", { count: card.lineCount })}</Text>
      <Button
        size="sm"
        accessibilityLabel={t("assistant.draft.open")}
        testID="assistant-draft-open"
        onPress={() => onOpen(card.id)}
      >
        <ButtonText>{t("assistant.draft.open")}</ButtonText>
      </Button>
    </VStack>
  );
}
