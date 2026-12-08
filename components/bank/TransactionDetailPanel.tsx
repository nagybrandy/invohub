// components/bank/TransactionDetailPanel.tsx
// One transfer after (or without) a decision: the matched invoices (a partial one shows
// its remaining balance), undo with a confirmation, restore for an ignored item, and the
// append-only history. Mutation controls are hidden for viewers.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Undo2 } from "lucide-react-native";
import { BankStatusChip } from "@/components/bank/BankStatusChip";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { BankCandidate, BankTransactionDetail } from "@/lib/bank/client-types";
import { formatBankAmount } from "@/lib/bank/ui";
import { type } from "@/lib/ui/type";

export type TransactionDetailPanelProps = {
  detail: BankTransactionDetail;
  canWrite: boolean;
  busy: boolean;
  onUndo: (matchId: string) => void;
  onRestore: () => void;
  /** Opens an invoice the hint points at. */
  onOpenInvoice?: (invoiceId: string) => void;
};

export function TransactionDetailPanel({ detail, canWrite, busy, onUndo, onRestore, onOpenInvoice }: TransactionDetailPanelProps) {
  const { t } = useTranslation();
  const { transaction: tx } = detail;
  const [undoing, setUndoing] = React.useState<BankCandidate | null>(null);
  const active = detail.candidates.filter((c) => c.decision === "confirmed" || c.decision === "auto");
  const overpaid = Number(tx.unallocatedAmount ?? 0) > 0;
  // A hint explains why nothing matched; once the transfer is decided it would mislead.
  const showHint = tx.status === "unmatched";

  return (
    <VStack space="md" testID="bank-detail">
      <Card className="gap-2 p-5">
        <HStack className="items-start justify-between gap-3">
          <Heading className={`min-w-0 flex-1 ${type.sectionTitle}`}>{tx.counterpartyName || t("bank.list.noName")}</Heading>
          <Text className={`shrink-0 ${type.itemTitle} ${type.money}`}>{formatBankAmount(tx.amount, tx.currency)}</Text>
        </HStack>
        <Text className={`break-words ${type.meta}`}>
          {tx.bookingDate}
          {tx.remittanceUnstructured ? ` · ${tx.remittanceUnstructured}` : ""}
        </Text>
        <BankStatusChip status={tx.status} overpaid={overpaid} />
        {overpaid ? (
          <Text className="text-[13px] text-warn">
            {t("bank.detail.overpayment", { amount: formatBankAmount(tx.unallocatedAmount ?? "0", tx.currency) })}
          </Text>
        ) : null}
        {showHint && tx.hint === "referencesProforma" ? <Text className={type.meta}>{t("bank.hint.proforma")}</Text> : null}
        {showHint && tx.hint === "referencesCancelled" ? <Text className={type.meta}>{t("bank.hint.cancelled")}</Text> : null}
        {showHint && tx.hint === "referencesOtherCurrency" && onOpenInvoice ? (
          <VStack space="xs" testID="hint-other-currency">
            <Text className={type.meta}>{t("bank.hint.otherCurrency")}</Text>
            {(detail.hintInvoices ?? []).map((inv) => (
              <Button
                key={inv.id}
                testID={`hint-invoice-${inv.id}`}
                variant="secondary"
                size="sm"
                onPress={() => onOpenInvoice(inv.id)}
              >
                <ButtonText>
                  {inv.number} · {formatBankAmount(inv.outstanding, inv.currency)}
                </ButtonText>
              </Button>
            ))}
          </VStack>
        ) : null}
        {canWrite && tx.status === "ignored" && tx.ignoreReason === "user" ? (
          <Button testID="restore" variant="secondary" size="sm" disabled={busy} onPress={() => !busy && onRestore()}>
            <ButtonText>{t("bank.restore")}</ButtonText>
          </Button>
        ) : null}
      </Card>

      {active.length > 0 ? (
        <VStack space="sm">
          <Heading className={type.itemTitle}>{t("bank.detail.matched")}</Heading>
          {active.map((c) => {
            const partial = c.kind === "partial" || Number(c.invoice.outstanding) > 0;
            return (
              <Card key={c.matchId} testID={`matched-${c.matchId}`} className="gap-2 p-4">
                <Text className={type.itemTitle}>
                  {c.invoice.number} · {c.invoice.clientName}
                </Text>
                {partial ? (
                  <>
                    <BankStatusChip status="confirmed" partial />
                    <Text className="text-[13px] font-semibold text-warn">
                      {t("bank.review.remainsAfter", { amount: formatBankAmount(c.invoice.outstanding, c.invoice.currency) })}
                    </Text>
                  </>
                ) : null}
                {canWrite ? (
                  <Button
                    testID={`undo-open-${c.matchId}`}
                    variant="secondary"
                    size="sm"
                    className="self-start"
                    disabled={busy}
                    onPress={() => setUndoing(c)}
                  >
                    <Undo2 size={14} />
                    <ButtonText>{t("bank.undo.action")}</ButtonText>
                  </Button>
                ) : null}
              </Card>
            );
          })}
        </VStack>
      ) : null}

      {detail.events.length > 0 ? (
        <VStack space="xs">
          <Heading className={type.itemTitle}>{t("bank.history.title")}</Heading>
          {detail.events.map((e) => (
            <Box key={e.id}>
              <Text className={type.meta}>
                {e.createdAt.slice(0, 16).replace("T", " ")} · {t(`bank.history.action.${e.action}`, { defaultValue: e.action })}
              </Text>
            </Box>
          ))}
        </VStack>
      ) : null}

      <ConfirmDialog
        testID="undo-dialog"
        open={undoing !== null}
        title={t("bank.undo.title")}
        message={t("bank.undo.body", { invoice: undoing?.invoice.number ?? "" })}
        confirmLabel={t("bank.undo.confirm")}
        cancelLabel={t("bank.undo.cancel")}
        busy={busy}
        onCancel={() => setUndoing(null)}
        onConfirm={() => {
          if (undoing) onUndo(undoing.matchId);
          setUndoing(null);
        }}
      />
    </VStack>
  );
}
