// app/(app)/invoices/bank/index.tsx
// Banki kivonat: upload a camt.053 / CSV statement, see what was parsed, browse the
// imported transactions by status. Viewers can read but not upload.
import { planFeatureErrorKey } from "@/lib/billing/feature-error";
import * as React from "react";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ImportFeedback } from "@/components/bank/ImportFeedback";
import { StatementUploadCard } from "@/components/bank/StatementUploadCard";
import { TransactionList } from "@/components/bank/TransactionList";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useBankActions, useBankTransactions } from "@/hooks/useBank";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import { ApiError } from "@/lib/api/client";
import type { BankImportResult, TxStatus } from "@/lib/bank/client-types";
import { routes } from "@/lib/navigation";
import { canWrite as roleCanWrite } from "@/lib/workspaces/permissions";
import { type } from "@/lib/ui/type";

export default function BankStatementScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { role } = useWorkspaces();
  const canWrite = roleCanWrite(role);
  const [filter, setFilter] = React.useState<TxStatus | undefined>(undefined);
  const list = useBankTransactions(filter);
  const actions = useBankActions();
  const [uploading, setUploading] = React.useState(false);
  const [result, setResult] = React.useState<BankImportResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [fileName, setFileName] = React.useState("");

  const onFile = async (file: File) => {
    setUploading(true);
    setResult(null);
    setError(null);
    setFileName(file.name);
    try {
      setResult(await actions.upload(file));
      await list.refresh();
    } catch (e) {
      // The API's `error` field carries unknown_format | unreadable_file | too_large.
      // A 402 planFeatureNotIncluded answer carries its code in `code`, not `error`.
      setError(planFeatureErrorKey(e) ? "planFeatureNotIncluded" : e instanceof ApiError ? e.message : "generic");
    } finally {
      setUploading(false);
    }
  };

  const needsReview = list.counts.needs_review ?? 0;

  return (
    <ScreenLayout
      header={
        <PageHeader
          title={t("bank.title")}
          subtitle={t("bank.subtitle")}
          primaryAction={
            needsReview > 0 ? (
              <Button testID="open-review" onPress={() => router.push(routes.bankReview)}>
                <ButtonText>{t("bank.summary.reviewCta", { count: needsReview })}</ButtonText>
              </Button>
            ) : undefined
          }
        />
      }
    >
      <VStack space="lg">
        {canWrite ? (
          <StatementUploadCard uploading={uploading} onFile={(f) => void onFile(f)} />
        ) : (
          <Text className={type.meta}>{t("bank.readOnly")}</Text>
        )}
        <ImportFeedback result={result} error={error} fileName={fileName} onReview={() => router.push(routes.bankReview)} />
        <TransactionList
          transactions={list.transactions}
          counts={list.counts}
          filter={filter}
          onFilter={setFilter}
          onOpen={(id) => router.push(routes.bankTransaction(id))}
          onRetry={() => void list.refresh()}
          loading={list.loading}
          error={list.error}
        />
      </VStack>
    </ScreenLayout>
  );
}
