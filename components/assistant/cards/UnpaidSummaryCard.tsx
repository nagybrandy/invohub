// components/assistant/cards/UnpaidSummaryCard.tsx
// Result card for unpaid_summary (spec §3.2): outstanding, overdue, overdue
// count and the oldest overdue days. Server-built numbers; no navigation.
import { Wallet } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CardHeader } from "@/components/assistant/cards/CardHeader";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { UnpaidSummaryCardData } from "@/lib/assistant/cards";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { InvoiceCurrency } from "@/lib/invoices/types";
import { type } from "@/lib/ui/type";

export function UnpaidSummaryCard({ card }: { card: UnpaidSummaryCardData }) {
  const { t } = useTranslation();
  const currency = card.currency as InvoiceCurrency;
  const anyOverdue = card.overdueCount > 0;
  return (
    <VStack className="gap-3 rounded-card border border-line bg-surface p-3.5" testID="assistant-unpaid-card">
      <CardHeader icon={Wallet} title={t("assistant.results.unpaid.title")} />
      <HStack className="flex-wrap gap-3">
        <VStack className="min-w-[140px] flex-1 gap-0.5">
          <Text className="text-xs text-muted-ink">{t("assistant.results.unpaid.outstanding")}</Text>
          <Text className={`text-xl font-bold text-ink ${type.money}`}>{formatCurrency(card.outstanding, currency)}</Text>
        </VStack>
        <VStack className="min-w-[140px] flex-1 gap-0.5">
          <Text className="text-xs text-muted-ink">{t("assistant.results.unpaid.overdue")}</Text>
          <Text className={`text-xl font-bold ${anyOverdue ? "text-err" : "text-ink"} ${type.money}`}>{formatCurrency(card.overdue, currency)}</Text>
        </VStack>
      </HStack>
      {anyOverdue ? (
        <VStack className="gap-0.5 rounded-control bg-err-wash px-3 py-2">
          <Text className="text-[13px] font-semibold text-err">{t("assistant.results.unpaid.overdueCount", { count: card.overdueCount })}</Text>
          {card.oldestOverdueDays > 0 ? (
            <Text className="text-xs text-err">{t("assistant.results.unpaid.oldest", { count: card.oldestOverdueDays })}</Text>
          ) : null}
        </VStack>
      ) : (
        <Text className="text-[13px] text-muted-ink">{t("assistant.results.unpaid.noneOverdue")}</Text>
      )}
    </VStack>
  );
}
