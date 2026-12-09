// app/(app)/invoices/bank/review.tsx
// Befizetések párosítása: one transfer at a time. We only suggest; an invoice becomes paid
// when a person confirms. Viewers see the queue without the mutation controls.
import * as React from "react";
import { Check } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ReviewQueueItem, type IgnoreReason } from "@/components/bank/ReviewQueueItem";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { StateView } from "@/components/layout/StateView";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useBankActions, useBankTransaction, useBankTransactions } from "@/hooks/useBank";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import type { BankAllocation } from "@/lib/bank/client-types";
import { routes } from "@/lib/navigation";
import { canWrite as roleCanWrite } from "@/lib/workspaces/permissions";

export default function BankReviewScreen() {
  const { t } = useTranslation();
  const { role } = useWorkspaces();
  const canWrite = roleCanWrite(role);
  const queue = useBankTransactions("needs_review");
  const actions = useBankActions();
  const [index, setIndex] = React.useState(0);
  const [actionError, setActionError] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  const total = queue.transactions.length;
  const current = queue.transactions[Math.min(index, Math.max(0, total - 1))];
  const { detail, loading: detailLoading, error: detailError, refresh: refreshDetail } = useBankTransaction(current?.id);
  // Controls stay disabled for the whole run: the mutation AND the queue refresh.
  const [running, setRunning] = React.useState(false);

  const header = (
    <PageHeader
      title={t("bank.review.title")}
      subtitle={t("bank.review.subtitle")}
      breadcrumb={[{ label: t("bank.title"), href: routes.bankStatement }, { label: t("bank.review.title") }]}
    />
  );

  // Every mutation: call the endpoint, refresh the queue; on failure keep the item and say so.
  const run = async (fn: () => Promise<unknown>, doneNotice?: string) => {
    if (running) return;
    setRunning(true);
    setActionError(false);
    try {
      await fn();
      setNotice(doneNotice ?? null);
    } catch {
      setActionError(true);
    }
    try {
      await queue.refresh();
    } finally {
      setRunning(false);
    }
  };

  if (queue.loading && total === 0) {
    return <ScreenLayout header={header}><StateView kind="loading" /></ScreenLayout>;
  }
  if (queue.error) {
    return (
      <ScreenLayout header={header}>
        <StateView kind="error" title={t("bank.error.load")} onRetry={() => void queue.refresh()} />
      </ScreenLayout>
    );
  }
  if (total === 0 || !current) {
    return (
      <ScreenLayout header={header}>
        <StateView kind="empty" icon={Check} title={t("bank.empty.queue.title")} description={t("bank.empty.queue.description")} />
      </ScreenLayout>
    );
  }

  return (
    <ScreenLayout header={header}>
      <VStack space="md">
        <Text accessibilityLiveRegion="polite" className="text-[13px] text-ok">
          {notice ?? ""}
        </Text>
        {actionError ? (
          <Text accessibilityRole="alert" className="text-[13px] text-err">
            {t("bank.error.action")}
          </Text>
        ) : null}
        {detailError ? (
          <StateView kind="error" title={t("bank.error.load")} onRetry={() => void refreshDetail()} />
        ) : detailLoading || !detail ? (
          <StateView kind="loading" />
        ) : (
          <ReviewQueueItem
            key={current.id}
            detail={detail}
            canWrite={canWrite}
            busy={running || actions.pending}
            position={{ index: Math.min(index, total - 1) + 1, total }}
            onConfirm={(allocations: BankAllocation[]) => void run(() => actions.confirm(current.id, allocations))}
            onReject={(invoiceId) => void run(() => actions.reject(current.id, invoiceId))}
            onIgnore={(reason: IgnoreReason) => void run(() => actions.ignore(current.id, reason))}
            onSkip={() => setIndex((i) => (i + 1) % total)}
          />
        )}
      </VStack>
    </ScreenLayout>
  );
}
