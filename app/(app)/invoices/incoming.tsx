// app/(app)/invoices/incoming.tsx
// Számlák > Bejövő számlák: invoices other businesses issued TO this account,
// pulled from NAV Online Számla (queryInvoiceDigest INBOUND) with the
// company's own NAV technical user. Read-only list; nothing is booked or paid
// from here. The empty state is an early return, never a FlatList
// ListEmptyComponent (AGENTS.md §3).
import * as React from "react";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { StateView } from "@/components/layout/StateView";
import { useIncomingInvoices } from "@/hooks/useIncomingInvoices";
import { ApiError } from "@/lib/api/client";
import { getBreadcrumb } from "@/lib/app-navigation";
import { formatDateOnly } from "@/lib/dates/format";
import { formatCurrency } from "@/lib/invoices/calculations";
import { routes } from "@/lib/navigation";
import { incomingSyncErrorKey, sortIncoming } from "@/lib/nav/incoming-ui";
import { type } from "@/lib/ui/type";

export default function IncomingInvoicesScreen() {
  const { t } = useTranslation();
  const { invoices, loading, error, refresh, sync } = useIncomingInvoices();
  const [syncing, setSyncing] = React.useState(false);
  const [message, setMessage] = React.useState<{ kind: "ok" | "error"; text: string; code?: string } | null>(null);

  async function handleSync() {
    setSyncing(true);
    setMessage(null);
    try {
      const result = await sync();
      setMessage({ kind: "ok", text: t("invoices.incoming.synced", { count: result.synced }) });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setMessage({ kind: "error", text: t(incomingSyncErrorKey(code)), code });
    } finally {
      setSyncing(false);
    }
  }

  const header = (
    <PageHeader
      title={t("invoices.incoming.title")}
      subtitle={t("invoices.incoming.lead")}
      breadcrumb={getBreadcrumb(routes.invoicesIncoming as string, t)}
      primaryAction={
        <Button testID="incoming-sync" onPress={() => void handleSync()} disabled={syncing}>
          <ButtonText>{syncing ? t("invoices.incoming.syncing") : t("invoices.incoming.sync")}</ButtonText>
        </Button>
      }
    />
  );

  const notice = message ? (
    <Box testID="incoming-message" accessibilityRole="alert" className="gap-2">
      <Text className={`${type.body} ${message.kind === "error" ? "text-err" : "text-ok"}`}>{message.text}</Text>
      {message.code === "navOwnCredentialsRequired" || message.code === "navDemoMode" || message.code === "navCredentials" ? (
        <Button size="sm" variant="secondary" className="self-start" testID="incoming-open-nav-settings" onPress={() => router.push(routes.settingsNav)}>
          <ButtonText>{t("invoices.incoming.openNavSettings")}</ButtonText>
        </Button>
      ) : null}
    </Box>
  ) : null;

  let body: React.ReactNode;
  if (loading && invoices.length === 0) {
    body = <StateView kind="loading" />;
  } else if (error && invoices.length === 0) {
    body = <StateView kind="error" title={t("invoices.incoming.loadFailed")} onRetry={() => void refresh()} />;
  } else if (invoices.length === 0) {
    body = <StateView kind="empty" title={t("invoices.incoming.emptyTitle")} description={t("invoices.incoming.emptyDescription")} />;
  } else {
    body = (
      <Box testID="incoming-list" className="overflow-hidden rounded-card bg-surface shadow-card">
        {sortIncoming(invoices).map((row) => (
          <Box key={row.id} testID={`incoming-row-${row.id}`} className="flex-row flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-3">
            <Box className="min-w-0 flex-1 gap-0.5">
              <Text className={`${type.body} font-semibold`}>{row.supplierName}</Text>
              <Text className={type.meta}>
                {t("invoices.incoming.rowMeta", {
                  number: row.invoiceNumber,
                  taxNumber: row.supplierTaxNumber ?? "–",
                  issued: formatDateOnly(row.issueDate),
                })}
              </Text>
              {row.dueDate ? <Text className={type.meta}>{t("invoices.incoming.due", { date: formatDateOnly(row.dueDate) })}</Text> : null}
            </Box>
            <Text className={`${type.body} font-semibold`}>{formatCurrency(Number(row.totalAmount), row.currency as never)}</Text>
          </Box>
        ))}
      </Box>
    );
  }

  return (
    <ScreenLayout header={header}>
      <Box className="gap-4">
        {notice}
        {body}
        <Text className={type.meta}>{t("invoices.incoming.footnote")}</Text>
      </Box>
    </ScreenLayout>
  );
}
