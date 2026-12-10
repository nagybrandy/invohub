// app/(app)/invoices/bank/[id].tsx
// One transaction: matched invoices (with undo), restore for an ignored item, history.
import * as React from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { TransactionDetailPanel } from "@/components/bank/TransactionDetailPanel";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { StateView } from "@/components/layout/StateView";
import { Text } from "@/components/ui/text";
import { useBankActions, useBankTransaction } from "@/hooks/useBank";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import { routes } from "@/lib/navigation";
import { canWrite as roleCanWrite } from "@/lib/workspaces/permissions";

export default function BankTransactionScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { role } = useWorkspaces();
  const canWrite = roleCanWrite(role);
  const { detail, loading, error, refresh } = useBankTransaction(id);
  const actions = useBankActions();
  const [actionError, setActionError] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  const header = (
    <PageHeader
      title={t("bank.title")}
      breadcrumb={[{ label: t("bank.title"), href: routes.bankStatement }, { label: t("bank.list.title") }]}
    />
  );

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setActionError(false);
    try {
      await fn();
      setNotice(done ?? null);
    } catch {
      setActionError(true);
    }
    await refresh();
  };

  if (loading && !detail) return <ScreenLayout header={header}><StateView kind="loading" /></ScreenLayout>;
  if (error || !detail) {
    return (
      <ScreenLayout header={header}>
        <StateView kind="error" title={t("bank.error.load")} onRetry={() => void refresh()} />
      </ScreenLayout>
    );
  }

  return (
    <ScreenLayout header={header}>
      <Text accessibilityLiveRegion="polite" className="text-[13px] text-ok">
        {notice ?? ""}
      </Text>
      {actionError ? (
        <Text accessibilityRole="alert" className="text-[13px] text-err">
          {t("bank.error.action")}
        </Text>
      ) : null}
      <TransactionDetailPanel
        detail={detail}
        canWrite={canWrite}
        busy={actions.pending}
        onUndo={(matchId) => void run(() => actions.undo(matchId), t("bank.undo.done"))}
        onRestore={() => void run(() => actions.restore(detail.transaction.id))}
        onOpenInvoice={(invoiceId) => router.push(routes.invoiceDetail(invoiceId))}
      />
    </ScreenLayout>
  );
}
