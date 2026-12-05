// components/bank/TransactionList.tsx
// The imported transactions, filterable by status. Loading / error / empty are early
// returns (never FlatList ListEmptyComponent, AGENTS.md §3); the filter row stays visible.
import { useTranslation } from "react-i18next";
import { Landmark } from "lucide-react-native";
import { BankStatusChip } from "@/components/bank/BankStatusChip";
import { StateView } from "@/components/layout/StateView";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { BankStatusCounts, TxRow, TxStatus } from "@/lib/bank/client-types";
import { formatBankAmount } from "@/lib/bank/ui";
import { type } from "@/lib/ui/type";

const FILTERS: { status: TxStatus; key: string }[] = [
  { status: "needs_review", key: "bank.status.needsReview" },
  { status: "auto_confirmed", key: "bank.status.autoConfirmed" },
  { status: "confirmed", key: "bank.status.confirmed" },
  { status: "unmatched", key: "bank.status.unmatched" },
  { status: "ignored", key: "bank.status.ignored" },
];

export type TransactionListProps = {
  transactions: TxRow[];
  counts: BankStatusCounts;
  filter: TxStatus | undefined;
  onFilter: (status: TxStatus | undefined) => void;
  onOpen: (id: string) => void;
  onRetry: () => void;
  loading: boolean;
  error: boolean;
};

export function TransactionList({ transactions, counts, filter, onFilter, onOpen, onRetry, loading, error }: TransactionListProps) {
  const { t } = useTranslation();
  const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);

  const filters = (
    <HStack accessibilityRole="tablist" accessibilityLabel={t("bank.filter.label")} className="flex-wrap gap-2">
      <FilterPill testID="filter-all" selected={filter === undefined} label={`${t("bank.filter.all")} (${total})`} onPress={() => onFilter(undefined)} />
      {FILTERS.map((f) => (
        <FilterPill
          key={f.status}
          testID={`filter-${f.status}`}
          selected={filter === f.status}
          label={`${t(f.key)} (${counts[f.status] ?? 0})`}
          onPress={() => onFilter(f.status)}
        />
      ))}
    </HStack>
  );

  let body: React.ReactNode;
  if (loading) {
    body = <StateView kind="loading" />;
  } else if (error) {
    body = <StateView kind="error" title={t("bank.error.load")} onRetry={onRetry} />;
  } else if (transactions.length === 0) {
    body = (
      <StateView
        kind="empty"
        icon={Landmark}
        title={filter ? t("bank.empty.filter.title") : t("bank.empty.first.title")}
        description={filter ? undefined : t("bank.empty.first.description")}
      />
    );
  } else {
    body = (
      <VStack space="sm">
        {transactions.map((row) => (
          <Pressable
            key={row.id}
            testID={`tx-row-${row.id}`}
            accessibilityRole="button"
            onPress={() => onOpen(row.id)}
            className="min-h-11 rounded-control border border-line bg-surface p-3"
          >
            <HStack className="items-start justify-between gap-3">
              <VStack className="min-w-0 flex-1" space="xs">
                <Text className={type.itemTitle}>{row.counterpartyName || t("bank.list.noName")}</Text>
                <Text className={`break-words ${type.meta}`}>
                  {row.bookingDate}
                  {row.remittanceUnstructured ? ` · ${row.remittanceUnstructured}` : ""}
                </Text>
                <BankStatusChip status={row.status} overpaid={Number(row.unallocatedAmount ?? 0) > 0} />
              </VStack>
              <Text className={`shrink-0 ${type.itemTitle} ${type.money}`}>{formatBankAmount(row.amount, row.currency)}</Text>
            </HStack>
          </Pressable>
        ))}
      </VStack>
    );
  }

  return (
    <VStack space="md" testID="bank-transactions">
      {filters}
      <Box>{body}</Box>
    </VStack>
  );
}

function FilterPill({ testID, selected, label, onPress }: { testID: string; selected: boolean; label: string; onPress: () => void }) {
  return (
    <Button
      testID={testID}
      size="sm"
      variant={selected ? "primary" : "secondary"}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
    >
      <ButtonText>{label}</ButtonText>
    </Button>
  );
}
