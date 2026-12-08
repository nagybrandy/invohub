// components/assistant/cards/InvoiceCard.tsx
// Result card for get_invoice (spec §3.2), built by the server from one of the
// account's own invoices: partner, number, dates, amount, paid part, status and
// the first line descriptions. The button opens the invoice (a draft opens in
// the editor). Read-only otherwise; free-text notes are never on the card.
import { ChevronRight, FileText } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { InvoiceStatusChip } from "@/components/invoices/InvoiceStatusChip";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { InvoiceCardData } from "@/lib/assistant/cards";
import { formatDateOnly } from "@/lib/dates/format";
import { formatCurrency } from "@/lib/invoices/calculations";
import { STATUS_VISUALS } from "@/lib/invoices/status-visuals";
import type { InvoiceCurrency, InvoiceStatus } from "@/lib/invoices/types";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";

export type InvoiceCardProps = {
  card: InvoiceCardData;
  /** `draft` is true for a draft (opens in the editor instead of the detail page). */
  onOpen: (invoiceId: string, draft: boolean) => void;
};

export function InvoiceCard({ card, onOpen }: InvoiceCardProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const draft = card.status === "draft";
  const currency = card.currency as InvoiceCurrency;
  const number = card.number ?? (draft ? t("assistant.results.list.noNumber") : "—");
  const status = (Object.prototype.hasOwnProperty.call(STATUS_VISUALS, card.status) ? card.status : "draft") as InvoiceStatus;
  const showPaid = !draft && card.paidAmount > 0 && card.paidAmount < card.gross;
  const more = card.lineCount - card.lines.length;
  return (
    <VStack className="gap-3 rounded-card border border-line bg-surface p-3.5" testID="assistant-invoice-card">
      <CardHeader icon={FileText} title={number} />
      <HStack className="items-start gap-3">
        <VStack className="min-w-0 flex-1 gap-0.5">
          <Text numberOfLines={1} className="text-sm font-semibold text-ink">
            {card.clientName}
          </Text>
          <Text numberOfLines={1} className="text-xs text-muted-ink">
            {t("assistant.results.invoice.dates", { issue: formatDateOnly(card.issueDate), due: formatDateOnly(card.dueDate) })}
          </Text>
        </VStack>
        <VStack className="items-end gap-1">
          <Text className={`text-base font-bold text-ink ${type.money}`}>{formatCurrency(card.gross, currency)}</Text>
          <InvoiceStatusChip status={status} />
        </VStack>
      </HStack>
      {showPaid ? (
        <Text className="text-xs text-muted-ink">
          {t("assistant.results.invoice.paid", { amount: formatCurrency(card.paidAmount, currency) })}
        </Text>
      ) : null}
      {card.lines.length > 0 ? (
        <VStack className="gap-0.5 border-t border-line pt-2">
          {card.lines.map((line, i) => (
            <Text key={i} numberOfLines={1} className="text-[13px] text-ink">
              {`• ${line}`}
            </Text>
          ))}
          {more > 0 ? <Text className="text-xs text-muted-ink">{t("assistant.results.invoice.moreLines", { count: more })}</Text> : null}
        </VStack>
      ) : null}
      <Pressable
        testID="assistant-invoice-open"
        accessibilityRole="link"
        accessibilityLabel={t("assistant.results.invoice.openLabel", { number, client: card.clientName })}
        onPress={() => onOpen(card.id, draft)}
        className="min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-control data-[hover=true]:bg-wash2"
      >
        <Text className="text-sm font-semibold text-primary">
          {t(draft ? "assistant.results.invoice.edit" : "assistant.results.invoice.open")}
        </Text>
        <ChevronRight size={16} color={icons.primary} />
      </Pressable>
    </VStack>
  );
}
