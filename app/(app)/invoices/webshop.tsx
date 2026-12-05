// app/(app)/invoices/webshop.tsx
// Invoices > "Webshopból érkezett, ellenőrizendő" (W1d, spec §10.2). Drafts
// only: nothing here is issued automatically. "Kiállítás" asks for the usual
// confirmation (restating the non-blocking reasons) and finalizes through the
// normal path. The empty state is an early return - never a FlatList
// ListEmptyComponent (AGENTS.md §3).
import * as React from "react";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Text } from "@/components/ui/text";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { StateView } from "@/components/layout/StateView";
import { ReviewRow } from "@/components/webshop/ReviewRow";
import { useWebshopReview } from "@/hooks/useWebshopReview";
import { ApiError } from "@/lib/api/client";
import { getBreadcrumb } from "@/lib/app-navigation";
import { routes } from "@/lib/navigation";
import type { ReviewItem } from "@/lib/webshop/review";
import { type } from "@/lib/ui/type";

export default function WebshopReviewScreen() {
  const { t } = useTranslation();
  const [reason, setReason] = React.useState<string | undefined>(undefined);
  const { items, refunds = [], counts, canAct, loading, error, refresh, issue, discard } = useWebshopReview(reason);
  const [issueTarget, setIssueTarget] = React.useState<ReviewItem | null>(null);
  const [discardTarget, setDiscardTarget] = React.useState<ReviewItem | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function handleIssue() {
    if (!issueTarget) return;
    setBusy(true);
    setMessage(null);
    setNotice(null);
    try {
      const result = await issue(issueTarget.id);
      // Issued, but the order's payment could not be recorded: a notice, not an error.
      if (result?.paidMarkFailed) setNotice(t("webshop.review.paidMarkFailed"));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setMessage(code ? t(`webshop.review.errors.${code}`, { defaultValue: t("webshop.review.issueFailed") }) : t("webshop.review.issueFailed"));
    } finally {
      setIssueTarget(null);
      setBusy(false);
    }
  }

  async function handleDiscard() {
    if (!discardTarget) return;
    setBusy(true);
    setMessage(null);
    try {
      await discard(discardTarget.id);
    } catch {
      setMessage(t("webshop.review.discardFailed"));
    } finally {
      setDiscardTarget(null);
      setBusy(false);
    }
  }

  const header = (
    <PageHeader
      title={t("webshop.review.title")}
      subtitle={t("webshop.review.lead")}
      breadcrumb={getBreadcrumb(routes.invoicesWebshopReview as string, t)}
    />
  );

  const chipCodes = Object.keys(counts);
  const filters =
    chipCodes.length > 0 || reason ? (
      <Box testID="webshop-review-filters" className="flex-row flex-wrap gap-2">
        <Button
          testID="webshop-filter-all"
          size="sm"
          variant={reason ? "secondary" : "primary"}
          className="min-h-[44px]"
          onPress={() => setReason(undefined)}
        >
          <ButtonText>{t("webshop.review.filterAll")}</ButtonText>
        </Button>
        {chipCodes.map((code) => (
          <Button
            key={code}
            testID={`webshop-filter-${code}`}
            size="sm"
            variant={reason === code ? "primary" : "secondary"}
            className="min-h-[44px]"
            onPress={() => setReason(code)}
          >
            <ButtonText>{`${t(`webshop.reason.${code}.chip`)} (${counts[code]})`}</ButtonText>
          </Button>
        ))}
      </Box>
    ) : null;

  let body: React.ReactNode;
  if (loading && items.length === 0) {
    body = <StateView kind="loading" />;
  } else if (error && items.length === 0) {
    body = <StateView kind="error" title={t("webshop.review.loadFailed")} description={error} onRetry={() => void refresh()} />;
  } else if (items.length === 0) {
    body = <StateView kind="empty" title={t("webshop.review.emptyTitle")} description={t("webshop.review.emptyDescription")} />;
  } else {
    body = (
      <Box testID="webshop-review-list" className="overflow-hidden rounded-card bg-surface shadow-card">
        {items.map((item) => (
          <ReviewRow
            key={item.id}
            item={item}
            canAct={canAct}
            onIssue={setIssueTarget}
            onEdit={(i) => i.invoiceId && router.push(routes.invoiceEdit(i.invoiceId))}
            onDiscard={setDiscardTarget}
          />
        ))}
      </Box>
    );
  }

  const refundSection =
    refunds.length > 0 ? (
      <Box testID="webshop-refund-section" className="gap-2 rounded-card bg-surface p-4 shadow-card">
        <Text className={`${type.body} font-semibold text-err`}>{t("webshop.review.refundsTitle")}</Text>
        <Text className={`${type.body} text-muted`}>{t("webshop.review.refundsLead")}</Text>
        {refunds.map((r) => (
          <Box key={r.id} testID={`webshop-refund-${r.id}`} className="flex-row flex-wrap items-center justify-between gap-2">
            <Text className={type.body}>
              {t("webshop.review.refundRow", { order: r.orderNumber ?? "", number: r.invoiceNumber, shop: r.shopName })}
            </Text>
            <Button
              testID={`webshop-refund-open-${r.id}`}
              size="sm"
              variant="secondary"
              className="min-h-[44px]"
              onPress={() => router.push(routes.invoiceDetail(r.invoiceId))}
            >
              <ButtonText>{t("webshop.review.refundOpen")}</ButtonText>
            </Button>
          </Box>
        ))}
      </Box>
    ) : null;

  const nonBlocking = issueTarget?.reasons.filter((r) => !r.blocking) ?? [];
  const issueMessage = [
    t("webshop.review.issueConfirmMessage"),
    ...(nonBlocking.length > 0
      ? [t("webshop.review.issueConfirmReasons"), ...nonBlocking.map((r) => `• ${t(`webshop.reason.${r.code}.chip`)}`)]
      : []),
  ].join("\n");

  return (
    <ScreenLayout header={header}>
      {message ? <Text testID="webshop-review-error" className={`${type.body} text-err`}>{message}</Text> : null}
      {notice ? <Text testID="webshop-review-notice" className={`${type.body} text-warn`}>{notice}</Text> : null}
      {refundSection}
      {filters}
      {body}
      <ConfirmDialog
        open={issueTarget !== null}
        title={t("webshop.review.issueConfirmTitle")}
        message={issueMessage}
        confirmLabel={t("webshop.review.issueConfirmButton")}
        cancelLabel={t("webshop.connect.cancel")}
        busy={busy}
        onConfirm={() => void handleIssue()}
        onCancel={() => setIssueTarget(null)}
        testID="webshop-issue-dialog"
      />
      <ConfirmDialog
        open={discardTarget !== null}
        title={t("webshop.review.discardConfirmTitle")}
        message={t("webshop.review.discardConfirmMessage")}
        confirmLabel={t("webshop.review.discardConfirmButton")}
        cancelLabel={t("webshop.connect.cancel")}
        destructive
        busy={busy}
        onConfirm={() => void handleDiscard()}
        onCancel={() => setDiscardTarget(null)}
        testID="webshop-discard-dialog"
      />
    </ScreenLayout>
  );
}
