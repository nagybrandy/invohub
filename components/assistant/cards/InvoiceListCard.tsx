// components/assistant/cards/InvoiceListCard.tsx
// Result card for list_invoices (spec §3.2), built by the server from the
// account's own invoices. A row opens the invoice (a draft opens in the
// editor); the footer opens the invoice list. Read-only otherwise.
import { ChevronRight, Files } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { InvoiceStatusChip } from "@/components/invoices/InvoiceStatusChip";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { InvoiceListCardData } from "@/lib/assistant/cards";
import { formatDateOnly } from "@/lib/dates/format";
import { formatCurrency } from "@/lib/invoices/calculations";
import { STATUS_I18N_KEY } from "@/lib/invoices/status-i18n";
import { STATUS_VISUALS } from "@/lib/invoices/status-visuals";
import type { InvoiceCurrency, InvoiceStatus } from "@/lib/invoices/types";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";

export type InvoiceListCardProps = {
  card: InvoiceListCardData;
  /** `draft` is true when the row is a draft (opens in the editor instead of the detail page). */
  onOpenInvoice: (invoiceId: string, draft: boolean) => void;
  onOpenList: () => void;
};

export function InvoiceListCard({ card, onOpenInvoice, onOpenList }: InvoiceListCardProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  return (
    <VStack className="gap-2.5 rounded-card border border-line bg-surface p-3.5" testID="assistant-invoice-list-card">
      <CardHeader
        icon={Files}
        title={t("assistant.results.list.title")}
        meta={t("assistant.results.list.shown", { shown: card.rows.length, total: card.total })}
      />
      <VStack className="gap-0">
        {card.rows.map((row, i) => {
          const draft = row.status === "draft";
          const amount = formatCurrency(row.gross, row.currency as InvoiceCurrency);
          const number = row.number ?? t("assistant.results.list.noNumber");
          const status = (Object.prototype.hasOwnProperty.call(STATUS_VISUALS, row.status) ? row.status : "draft") as InvoiceStatus;
          const due = t("assistant.results.list.due", { date: formatDateOnly(row.dueDate) });
          return (
            <Pressable
              key={row.id}
              testID="assistant-invoice-row"
              accessibilityRole="button"
              accessibilityLabel={t("assistant.results.list.rowLabel", { client: row.clientName, number, amount, status: t(STATUS_I18N_KEY[status]), due })}
              onPress={() => onOpenInvoice(row.id, draft)}
              className={`min-h-[52px] phone:min-h-[56px] flex-row items-center gap-3 px-1 py-2 data-[hover=true]:bg-wash2 ${
                i > 0 ? "border-t border-line" : ""
              }`}
            >
              <VStack className="min-w-0 flex-1 gap-0.5">
                <Text numberOfLines={1} className="text-sm font-semibold text-ink">
                  {row.clientName}
                </Text>
                <Text numberOfLines={1} className="text-xs text-muted-ink">
                  {`${number} · ${due}`}
                </Text>
              </VStack>
              <VStack className="items-end gap-1">
                <Text className={`text-sm font-semibold text-ink ${type.money}`}>{amount}</Text>
                <InvoiceStatusChip status={status} />
              </VStack>
              <ChevronRight size={16} color={icons.muted} />
            </Pressable>
          );
        })}
      </VStack>
      <Pressable
        testID="assistant-invoice-list-all"
        accessibilityRole="link"
        onPress={onOpenList}
        className="min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-control data-[hover=true]:bg-wash2"
      >
        <Text className="text-sm font-semibold text-primary">{t("assistant.results.list.all")}</Text>
        <ChevronRight size={16} color={icons.primary} />
      </Pressable>
    </VStack>
  );
}
