// app/(app)/invoices/[id]/index.tsx
// Invoice detail: a money header that says the money (D2/D3), a status
// timeline + NAV state above the document preview (D6), exactly one solid
// action chosen by status with secondaries in a "Továbbiak" menu, and
// Sztornó/Törlés collapsed in a DangerZone (D1) — replacing the previous
// row of 11 identical outline buttons.
import * as React from "react";
import { ActivityIndicator, Linking, Platform } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Copy, CreditCard, Download, FileCode, FileEdit, Mail, Repeat, Wallet, CheckCircle2 } from "lucide-react-native";
import { Button, ButtonText } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChoicePill, ChoicePillGroup } from "@/components/ui/choice-pill";
import {
  FormControl,
  FormControlLabel,
  FormControlLabelText,
} from "@/components/ui/form-control";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { InvoicePdfPreview } from "@/components/invoices/InvoicePdfPreview";
import { InvoiceMoneyHeader } from "@/components/invoices/InvoiceMoneyHeader";
import { InvoiceTimeline, type NavTimelineState } from "@/components/invoices/InvoiceTimeline";
import { PostIssuePartnerNotice } from "@/components/invoices/PostIssuePartnerNotice";
import { NavStatusCard } from "@/components/invoices/NavStatusCard";
import {
  NavExchangeRateAuditCard,
  type NavExchangeRateAuditReport,
} from "@/components/invoices/NavExchangeRateAuditCard";
import { DangerZone } from "@/components/layout/DangerZone";
import type { OverflowMenuItem } from "@/components/layout/OverflowMenu";
import { AnchoredPopover } from "@/components/layout/AnchoredPopover";
import { PageHeader } from "@/components/layout/PageHeader";
import { MakeRecurringSheet } from "@/components/recurring/MakeRecurringSheet";
import { canMakeRecurring } from "@/lib/lists/invoice-menu";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { apiFetch, ApiError, invoicePdfUrl } from "@/lib/api/client";
import { copyText } from "@/lib/clipboard";
import { saveDownload } from "@/components/settings/save-download";
import { formatCurrency } from "@/lib/invoices/calculations";
import { downloadEInvoice, eInvoiceDownloadMessage } from "@/lib/invoices/e-invoice/download";
import { isMissingExchangeRate } from "@/lib/invoices/exchange-rate";
import { SEND_INVOICE_ERROR_I18N_KEY } from "@/lib/invoices/send-error-i18n";
import { STATUS_I18N_KEY } from "@/lib/invoices/status-i18n";
import { isOverdue } from "@/lib/invoices/status-visuals";
import type { Invoice, PaymentMethod } from "@/lib/invoices/types";
import { isPaymentProviderAvailable } from "@/lib/payments/availability";
import { routes } from "@/lib/navigation";
import { composerLimit } from "@/lib/billing/composer-limit";
import { useBillingStatus } from "@/hooks/useBillingStatus";
import { useRouteParam } from "@/lib/routing/route-param";
import { useIconColors } from "@/lib/theme/icon-colors";
import { confirmAsync } from "@/lib/ui/confirm";
import { TAP_TARGET_MIN_H } from "@/lib/ui/tap-target";
import { useIsDesktop } from "@/lib/useIsDesktop";

type InvoiceLinks = {
  originalInvoice: Invoice | null;
  modifiesInvoice: Invoice | null;
  stornoDocuments: Invoice[];
  correctionDocuments: Invoice[];
  convertedFromInvoice: Invoice | null;
  convertedToInvoices: Invoice[];
};

type NavSubmissionRow = {
  status: string;
  transactionId: string | null;
};

const MARK_PAID_METHODS: { value: PaymentMethod; i18nKey: string }[] = [
  { value: "transfer", i18nKey: "invoices.paymentMethods.transfer" },
  { value: "cash", i18nKey: "invoices.paymentMethods.cash" },
  { value: "card", i18nKey: "invoices.paymentMethods.card" },
  { value: "other", i18nKey: "invoices.paymentMethods.other" },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

// Maps a `code` an API route sends on a 400/409 (see convert+api.ts,
// storno+api.ts, modify+api.ts) to the i18n key with the matching Hungarian/
// English copy — otherwise those routes' error bodies never reach the user
// (apiFetch/ApiError only surface `error`/`statusText` unless a caller
// reads `code`).
const ERROR_CODE_I18N_KEY: Record<string, string> = {
  // pay-link+api.ts (online card payment)
  onlinePaymentInactive: "onlinePayment.invoice.inactive",
  notPayable: "onlinePayment.invoice.notPayable",
  notProforma: "invoices.convert.notProforma",
  cancelled: "invoices.convert.cancelledSource",
  // final-invoice+api.ts: the advance was already deducted / cannot be deducted.
  advanceAlreadyDeducted: "invoices.finalInvoice.alreadyDeducted",
  notAdvance: "invoices.finalInvoice.notDeductible",
  notIssued: "invoices.finalInvoice.notDeductible",
  currencyMismatch: "invoices.finalInvoice.notDeductible",
  partnerMismatch: "invoices.finalInvoice.notDeductible",
  exchangeRateMissing: "invoices.finalInvoice.notDeductible",
  proformaNotStornoable: "invoices.errors.proformaNotStornoable",
  advanceDeducted: "invoices.errors.advanceDeducted",
  // Defense in depth: the overflow menu already hides Revolut/Barion when
  // isPaymentProviderAvailable() is false (see lib/payments/availability.ts),
  // but a stale client could still call /api/payments for one.
  paymentProviderUnavailable: "invoices.detail.paymentProviderUnavailable",
  // The send/resend action (handleSend below) can fail with any of these
  // codes — shared with the composer so the mapping can't drift between
  // the two entry points to the same server-side send.
  ...SEND_INVOICE_ERROR_I18N_KEY,
};

export default function InvoiceDetailScreen() {
  const id = useRouteParam("id");
  const navError = useRouteParam("navError");
  const { t } = useTranslation();
  const { status: billingStatus } = useBillingStatus();
  // Storno and helyesbítő are never limited; only creating a new document is.
  const atPlanLimit = composerLimit(billingStatus, "invoice").blocked;
  const icons = useIconColors();
  const isDesktop = useIsDesktop();
  const [invoice, setInvoice] = React.useState<Invoice | null>(null);
  const [recurringOpen, setRecurringOpen] = React.useState(false);
  const [links, setLinks] = React.useState<InvoiceLinks | null>(null);
  const [navSubmission, setNavSubmission] = React.useState<NavSubmissionRow | null>(null);
  const [exchangeRateReport, setExchangeRateReport] = React.useState<NavExchangeRateAuditReport>({
    kind: "none",
  });
  const [correctionBusy, setCorrectionBusy] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const [showMarkPaid, setShowMarkPaid] = React.useState(false);
  const [paidMethod, setPaidMethod] = React.useState<PaymentMethod>("transfer");
  const [paidAt, setPaidAt] = React.useState(todayIso());
  const [paidAmount, setPaidAmount] = React.useState("");

  const reload = React.useCallback(async () => {
    if (!id) return;
    setLoadError(null);
    try {
      const [invoiceData, linksData, navData] = await Promise.all([
        apiFetch<{ invoice: Invoice }>(`/api/invoices/${id}`),
        apiFetch<InvoiceLinks>(`/api/invoices/${id}/links`),
        apiFetch<{ submissions: NavSubmissionRow[]; exchangeRateReport?: NavExchangeRateAuditReport }>(
          `/api/nav/status?invoiceId=${encodeURIComponent(id)}`
        ).catch(() => ({ submissions: [], exchangeRateReport: { kind: "none" as const } })),
      ]);
      setInvoice(invoiceData.invoice);
      setLinks(linksData);
      setNavSubmission(navData.submissions[0] ?? null);
      setExchangeRateReport(navData.exchangeRateReport ?? { kind: "none" });
      const totalAmount = invoiceData.invoice.lineItems.reduce(
        (sum, li) => sum + li.quantity * li.unitPrice * (1 + li.vatRate / 100),
        0
      );
      const alreadyPaid = invoiceData.invoice.paidAmount ?? 0;
      const outstanding = Math.max(0, totalAmount - alreadyPaid);
      setPaidAmount(String(outstanding));
    } catch (e) {
      setInvoice(null);
      setLoadError(e instanceof Error ? e.message : "Failed to load invoice.");
    }
  }, [id]);

  React.useEffect(() => {
    if (!id) return;
    void reload().finally(() => setLoading(false));
  }, [id, reload]);

  // Surfaces a NAV submission failure carried forward via ?navError= from
  // invoices/new.tsx — that screen navigates away immediately after a
  // failed submit, so a local error there is never seen.
  React.useEffect(() => {
    if (navError) {
      setMessage(t("invoices.errors.navSubmitFailedWithReason", { reason: navError }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navError]);

  async function runAction(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      const codeKey = e instanceof ApiError && e.code ? ERROR_CODE_I18N_KEY[e.code] : undefined;
      setMessage(
        codeKey
          ? t(codeKey)
          : e instanceof Error
            ? e.message
            : t("invoices.detail.actionFailed")
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleSend() {
    if (!id) return;
    await apiFetch(`/api/invoices/${id}/send`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    setMessage(t("invoices.detail.emailSent"));
    await reload();
  }

  async function handleDelete() {
    if (!id) return;
    const confirmed = await confirmAsync({
      title: t("invoices.detail.deleteTitle"),
      message: t("invoices.detail.deleteMessage", { number: invoice?.invoiceNumber }),
      confirmLabel: t("invoices.detail.deleteAction"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (!confirmed) return;
    await runAction("delete", async () => {
      await apiFetch(`/api/invoices/${id}`, { method: "DELETE" });
      router.replace(routes.invoices);
    });
  }

  async function handleStorno() {
    if (!id) return;
    const confirmed = await confirmAsync({
      title: t("invoices.detail.stornoTitle"),
      message: t("invoices.detail.stornoMessage"),
      confirmLabel: t("invoices.detail.stornoConfirm"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (!confirmed) return;
    await runAction("storno", async () => {
      const data = await apiFetch<{ invoice: Invoice }>(
        `/api/invoices/${id}/storno`,
        { method: "POST" }
      );
      setMessage(t("invoices.detail.stornoCreated", { number: data.invoice.invoiceNumber }));
      router.push(routes.invoiceDetail(data.invoice.id));
    });
  }

  async function handleDuplicate() {
    if (!id) return;
    await runAction("duplicate", async () => {
      const data = await apiFetch<{ invoice: Invoice }>(
        `/api/invoices/${id}/duplicate`,
        { method: "POST" }
      );
      router.push(routes.invoiceEdit(data.invoice.id));
    });
  }

  async function handleMarkPaid() {
    if (!id) return;
    await runAction("markPaid", async () => {
      const data = await apiFetch<{ invoice: Invoice }>(`/api/invoices/${id}/mark-paid`, {
        method: "POST",
        body: JSON.stringify({
          paymentMethod: paidMethod,
          paidAt: new Date(paidAt).toISOString(),
          paidAmount: Number(paidAmount) || 0,
        }),
      });
      setInvoice(data.invoice);
      setMessage(
        t("invoices.markPaid.success", { status: t(STATUS_I18N_KEY[data.invoice.status]) })
      );
      setShowMarkPaid(false);
    });
  }

  async function handleConvert() {
    if (!id) return;
    await runAction("convert", async () => {
      try {
        const data = await apiFetch<{ invoice: Invoice }>(
          `/api/invoices/${id}/convert`,
          { method: "POST" }
        );
        router.push(routes.invoiceEdit(data.invoice.id));
      } catch (e) {
        // A live conversion already exists (409) — this is not a failure,
        // it means someone else (or a previous click) already made the
        // invoice; go straight there, exactly like "Számla megnyitása".
        if (e instanceof ApiError && e.status === 409) {
          const existing = (e.body as { invoice?: Invoice } | undefined)?.invoice;
          if (existing?.id) {
            router.push(routes.invoiceDetail(existing.id));
            return;
          }
        }
        throw e;
      }
    });
  }

  async function handleFinalInvoice() {
    if (!id) return;
    await runAction("finalInvoice", async () => {
      const data = await apiFetch<{ invoice: Invoice }>(`/api/invoices/${id}/final-invoice`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.push(routes.invoiceEdit(data.invoice.id));
    });
  }

  async function handleCorrection() {
    if (!id) return;
    const confirmed = await confirmAsync({
      title: t("invoices.correction.confirmTitle"),
      message: t("invoices.correction.confirmMessage"),
      confirmLabel: t("invoices.correction.confirm"),
      cancelLabel: t("common.cancel"),
    });
    if (!confirmed) return;
    await runAction("correction", async () => {
      const data = await apiFetch<{ invoice: Invoice }>(
        `/api/invoices/${id}/modify`,
        { method: "POST" }
      );
      router.push(routes.invoiceEdit(data.invoice.id));
    });
  }

  async function handleDownloadPdf() {
    if (!id) return;
    const url = invoicePdfUrl(id);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    await Linking.openURL(url);
  }

  // Structured e-invoice (UBL 2.1 / EN 16931) next to the PDF; a 422 names
  // what is missing (lib/invoices/e-invoice/download.ts).
  async function handleDownloadEInvoice() {
    if (!id) return;
    setMessage(null);
    const result = await downloadEInvoice(id, { save: saveDownload });
    setMessage(eInvoiceDownloadMessage(t, result));
  }

  async function handleCopyPayLink() {
    if (!id) return;
    await runAction("payLink", async () => {
      const data = await apiFetch<{ url: string }>(`/api/invoices/${id}/pay-link`, { method: "POST" });
      await copyText(data.url);
      setMessage(t("onlinePayment.invoice.copied", { url: data.url }));
    });
  }

  async function handlePaymentLink(provider: "revolut" | "barion") {
    if (!id) return;
    await runAction(provider, async () => {
      const data = await apiFetch<{ payment: { url: string } }>("/api/payments", {
        method: "POST",
        body: JSON.stringify({ invoiceId: id, provider }),
      });
      setMessage(
        provider === "revolut"
          ? t("invoices.detail.revolutLink", { url: data.payment.url })
          : t("invoices.detail.barionLink", { url: data.payment.url })
      );
    });
  }

  if (loading) {
    return (
      <ScreenLayout>
        <ActivityIndicator />
      </ScreenLayout>
    );
  }

  if (loadError || !invoice) {
    return (
      <ScreenLayout>
        <VStack space="md">
          <Text className="text-err">{loadError ?? t("invoices.detail.notFound")}</Text>
          <Button variant="outline" onPress={() => void reload()}>
            <ButtonText>{t("invoices.detail.retry")}</ButtonText>
          </Button>
        </VStack>
      </ScreenLayout>
    );
  }

  const overdue = isOverdue(invoice, new Date());
  const finalized = invoice.status !== "draft";
  const isProforma = invoice.documentType === "proforma";
  const liveConversion =
    links?.convertedToInvoices?.find((inv) => inv.status !== "cancelled") ?? null;

  // Exactly one solid primary action, chosen by status (D1, spec §3.2).
  let primaryLabel = t("invoices.detail.edit");
  let primaryOnPress = () => router.push(routes.invoiceEdit(id!));
  let primaryBusyKey: string | null = null;
  if (isProforma && liveConversion) {
    primaryLabel = t("invoices.convert.openExisting");
    primaryOnPress = () => router.push(routes.invoiceDetail(liveConversion.id));
  } else if (isProforma) {
    primaryLabel = t("invoices.convert.action");
    primaryOnPress = () => void handleConvert();
    primaryBusyKey = "convert";
  } else if (invoice.status === "sent" || invoice.status === "unpaid" || invoice.status === "overdue") {
    primaryLabel = t("invoices.detail.emailReminder");
    primaryOnPress = () => void runAction("send", handleSend);
    primaryBusyKey = "send";
  } else if (invoice.status === "partially_paid") {
    primaryLabel = t("invoices.markPaid.action");
    primaryOnPress = () => setShowMarkPaid((v) => !v);
  } else if (invoice.status === "paid") {
    primaryLabel = t("invoices.list.pdfAction");
    primaryOnPress = () => void handleDownloadPdf();
  } else if (invoice.status === "cancelled") {
    primaryLabel = t("invoices.list.duplicateAction");
    primaryOnPress = () => void handleDuplicate();
  }

  // Only an issued (numbered, not cancelled) előlegszámla can be settled by a végszámla.
  const canCreateFinalInvoice =
    invoice.documentType === "advance" && invoice.status !== "draft" && invoice.status !== "cancelled";

  const markPaidDisabled = invoice.status === "draft" || invoice.status === "cancelled" || invoice.status === "paid";

  const overflowItems: OverflowMenuItem[] = [
    { label: t("invoices.list.duplicateAction"), icon: Copy, disabled: atPlanLimit, onPress: () => void handleDuplicate() },
    ...(canMakeRecurring(invoice)
      ? [{ label: t("recurring.makeRecurring"), icon: Repeat, onPress: () => setRecurringOpen(true) } satisfies OverflowMenuItem]
      : []),
    {
      label: t("invoices.correction.action"),
      icon: FileEdit,
      disabled: invoice.status === "draft" || invoice.status === "cancelled" || isProforma,
      onPress: () => void handleCorrection(),
    },
    { label: t("invoices.list.pdfAction"), icon: Download, onPress: () => void handleDownloadPdf() },
    ...(invoice.status !== "draft" && !isProforma
      ? [
          {
            label: t("invoices.eInvoice.action"),
            icon: FileCode,
            onPress: () => void handleDownloadEInvoice(),
          } satisfies OverflowMenuItem,
        ]
      : []),
    // Online card payment (Stripe Connect): the API says when it is not set up.
    ...(invoice.status !== "draft" && invoice.status !== "cancelled" && invoice.status !== "paid" &&
    invoice.documentType !== "storno" && invoice.documentType !== "modify"
      ? [
          {
            label: t("onlinePayment.invoice.copyLink"),
            icon: CreditCard,
            onPress: () => void handleCopyPayLink(),
          } satisfies OverflowMenuItem,
        ]
      : []),
    // Revolut/Barion are placeholder adapters (no real provider API call —
    // see lib/payments/availability.ts) until a real integration ships, so
    // they're hidden rather than handing out a link that goes nowhere.
    ...(isPaymentProviderAvailable("revolut")
      ? [
          {
            label: t("invoices.detail.revolut"),
            icon: Wallet,
            onPress: () => void handlePaymentLink("revolut"),
          } satisfies OverflowMenuItem,
        ]
      : []),
    ...(isPaymentProviderAvailable("barion")
      ? [
          {
            label: t("invoices.detail.barion"),
            icon: Wallet,
            onPress: () => void handlePaymentLink("barion"),
          } satisfies OverflowMenuItem,
        ]
      : []),
  ];

  const nav: NavTimelineState | null = navSubmission
    ? {
        status: navSubmission.status,
        label: t(`invoices.nav.statusValues.${navSubmission.status.toLowerCase()}`, {
          defaultValue: navSubmission.status,
        }),
        transactionId: navSubmission.transactionId,
      }
    : null;

  return (
    <ScreenLayout
      header={
        <PageHeader
          title={invoice.invoiceNumber || t("invoices.status.draft")}
          breadcrumb={[{ label: t("invoices.title"), href: routes.invoices }, { label: invoice.invoiceNumber || t("invoices.status.draft") }]}
          // The "···" lives at the far right of the page header, not inside
          // the money card's action cluster.
          overflowActions={overflowItems}
          overflowLabel={t("invoices.detail.overflowLabel")}
        />
      }
    >
      <VStack space="lg">
        <PostIssuePartnerNotice invoiceId={invoice.id} />
        {atPlanLimit ? (
          <Text className="text-[13px] text-muted-ink" testID="invoice-detail-limit-note">
            {t("subscription.detail.limitNote")}
          </Text>
        ) : null}
        <InvoiceMoneyHeader
          invoice={invoice}
          primaryAction={
            <Button
              variant="default"
              disabled={(!!primaryBusyKey && busy === primaryBusyKey) || (atPlanLimit && (primaryBusyKey === "convert" || invoice.status === "cancelled"))}
              onPress={primaryOnPress}
            >
              <ButtonText>{primaryLabel}</ButtonText>
            </Button>
          }
          secondaryAction={
            // The mark-paid form opens right next to its button, not at the
            // bottom of the page (AnchoredPopover: portal on web, Modal native).
            <AnchoredPopover
              open={showMarkPaid}
              onClose={() => setShowMarkPaid(false)}
              testID="invoice-detail-mark-paid-popover"
              anchor={
                <Button
                  size="sm"
                  variant="outline"
                  disabled={markPaidDisabled}
                  onPress={() => setShowMarkPaid((v) => !v)}
                  testID="invoice-detail-mark-paid-toggle"
                >
                  <CheckCircle2 size={14} color={icons.foreground} />
                  <ButtonText>{t("invoices.markPaid.action")}</ButtonText>
                </Button>
              }
            >
              <VStack space="md">
                <Text className="font-semibold">{t("invoices.markPaid.title")}</Text>
                <FormControl>
                  <FormControlLabel>
                    <FormControlLabelText>{t("invoices.fields.paymentMethod")}</FormControlLabelText>
                  </FormControlLabel>
                  <ChoicePillGroup accessibilityLabel={t("invoices.fields.paymentMethod")}>
                    {MARK_PAID_METHODS.map((pm) => (
                      <ChoicePill
                        key={pm.value}
                        selected={paidMethod === pm.value}
                        onPress={() => setPaidMethod(pm.value)}
                        accessibilityLabel={t(pm.i18nKey)}
                      >
                        <Text size="sm" className="font-light">{t(pm.i18nKey)}</Text>
                      </ChoicePill>
                    ))}
                  </ChoicePillGroup>
                </FormControl>
                <HStack space="sm">
                  <FormControl className="flex-1">
                    <FormControlLabel>
                      <FormControlLabelText>{t("invoices.markPaid.paidAt")}</FormControlLabelText>
                    </FormControlLabel>
                    <Input>
                      <InputField value={paidAt} onChangeText={setPaidAt} placeholder="ÉÉÉÉ-HH-NN" />
                    </Input>
                  </FormControl>
                  <FormControl className="flex-1">
                    <FormControlLabel>
                      <FormControlLabelText>{t("invoices.markPaid.paidAmount")}</FormControlLabelText>
                    </FormControlLabel>
                    <Input>
                      <InputField
                        keyboardType="decimal-pad"
                        value={paidAmount}
                        onChangeText={setPaidAmount}
                      />
                    </Input>
                    {(invoice.paidAmount ?? 0) > 0 ? (
                      <Text size="xs" className="mt-1 text-muted-ink">
                        {t("invoices.markPaid.paidAmountHint", {
                          amount: formatCurrency(invoice.paidAmount ?? 0, invoice.currency),
                        })}
                      </Text>
                    ) : null}
                  </FormControl>
                </HStack>
                <HStack space="sm">
                  <Button
                    disabled={busy === "markPaid"}
                    onPress={() => void handleMarkPaid()}
                    testID="invoice-detail-mark-paid-confirm"
                  >
                    <ButtonText>{t("invoices.markPaid.confirm")}</ButtonText>
                  </Button>
                  <Button variant="outline" onPress={() => setShowMarkPaid(false)}>
                    <ButtonText>{t("invoices.markPaid.cancel")}</ButtonText>
                  </Button>
                </HStack>
              </VStack>
            </AnchoredPopover>
          }
        />

        {canCreateFinalInvoice ? (
          <Button
            variant="outline"
            className={`self-start ${TAP_TARGET_MIN_H}`}
            disabled={busy === "finalInvoice"}
            onPress={() => void handleFinalInvoice()}
            testID="invoice-detail-final-invoice"
          >
            <ButtonText>{t("invoices.finalInvoice.action")}</ButtonText>
          </Button>
        ) : null}

        {isMissingExchangeRate(invoice) ? (
          <Card className="border-err-line bg-err-wash p-4" testID="exchange-rate-fix-detail-card">
            <VStack space="sm">
              <Text className="font-semibold text-err">
                {t("invoices.exchangeRateFix.detailTitle")}
              </Text>
              <Text size="sm" className="text-muted-ink">
                {t("invoices.exchangeRateFix.detailBody", { currency: invoice.currency })}
              </Text>
              <Button
                variant="danger"
                className={`self-start ${TAP_TARGET_MIN_H}`}
                onPress={() => router.push(routes.invoiceEdit(invoice.id, { focus: "exchangeRate" }))}
              >
                <ButtonText>{t("invoices.exchangeRateFix.addRate")}</ButtonText>
              </Button>
            </VStack>
          </Card>
        ) : null}

        {/*
          Suppressed whenever the exchange-rate-fix card above is showing:
          when the invoice has no usable current rate, the audit card can
          only ever render its "add the rate first" branch (currentRate is
          always null in that state — see resolveExchangeRate), which is the
          same "Árfolyam megadása" CTA as the card above, routing to the
          same place. Rendering both reads as two competing destructive
          boxes for one action; see the plan's §7 "one clear next step, not
          two competing red boxes."
        */}
        {(links?.correctionDocuments?.length ?? 0) === 0 && !isMissingExchangeRate(invoice) ? (
          <NavExchangeRateAuditCard
            report={exchangeRateReport}
            currency={invoice.currency}
            busy={correctionBusy}
            onIssueCorrection={() => {
              setCorrectionBusy(true);
              void handleCorrection().finally(() => setCorrectionBusy(false));
            }}
            onAddRate={() => router.push(routes.invoiceEdit(invoice.id, { focus: "exchangeRate" }))}
          />
        ) : null}

        <InvoiceTimeline invoice={invoice} nav={nav} />

        {/* NAV Online Számla: status, "Beküldés"/"Újrapróbálás", polling.
            Every finalized számla-type document (incl. storno/helyesbítő);
            never a draft or a díjbekérő. */}
        {finalized && !isProforma ? (
          <NavStatusCard invoiceId={invoice.id} onChanged={() => void reload()} />
        ) : null}

        {links &&
        (links.originalInvoice ||
          links.modifiesInvoice ||
          links.convertedFromInvoice ||
          (links.stornoDocuments?.length ?? 0) > 0 ||
          (links.correctionDocuments?.length ?? 0) > 0 ||
          (links.convertedToInvoices?.length ?? 0) > 0) ? (
          <Card className="p-4">
            <VStack space="xs">
              <Text className="font-semibold">{t("invoices.links.title")}</Text>
              {links.originalInvoice ? (
                <Pressable
                  onPress={() => router.push(routes.invoiceDetail(links.originalInvoice!.id))}
                  accessibilityRole="link"
                  className={`justify-center ${TAP_TARGET_MIN_H}`}
                >
                  <Text size="sm" className="text-primary">
                    {t("invoices.links.stornoOf", { number: links.originalInvoice.invoiceNumber })}
                  </Text>
                </Pressable>
              ) : null}
              {links.modifiesInvoice ? (
                <Pressable
                  onPress={() => router.push(routes.invoiceDetail(links.modifiesInvoice!.id))}
                  accessibilityRole="link"
                  className={`justify-center ${TAP_TARGET_MIN_H}`}
                >
                  <Text size="sm" className="text-primary">
                    {t("invoices.links.modifiesOf", { number: links.modifiesInvoice.invoiceNumber })}
                  </Text>
                </Pressable>
              ) : null}
              {(links.stornoDocuments ?? []).map((doc) => (
                <Pressable
                  key={doc.id}
                  onPress={() => router.push(routes.invoiceDetail(doc.id))}
                  accessibilityRole="link"
                  className={`justify-center ${TAP_TARGET_MIN_H}`}
                >
                  <Text size="sm" className="text-primary">
                    {t("invoices.links.stornoDocument")}: {doc.invoiceNumber}
                  </Text>
                </Pressable>
              ))}
              {(links.correctionDocuments ?? []).map((doc) => (
                <Pressable
                  key={doc.id}
                  onPress={() => router.push(routes.invoiceDetail(doc.id))}
                  accessibilityRole="link"
                  className={`justify-center ${TAP_TARGET_MIN_H}`}
                >
                  <Text size="sm" className="text-primary">
                    {t("invoices.links.modifiedBy")}: {doc.invoiceNumber || t("invoices.status.draft")}
                  </Text>
                </Pressable>
              ))}
              {links.convertedFromInvoice ? (
                <Pressable
                  onPress={() => router.push(routes.invoiceDetail(links.convertedFromInvoice!.id))}
                  accessibilityRole="link"
                  className={`justify-center ${TAP_TARGET_MIN_H}`}
                >
                  <Text size="sm" className="text-primary">
                    {t("invoices.links.convertedFrom", { number: links.convertedFromInvoice.invoiceNumber })}
                  </Text>
                </Pressable>
              ) : null}
              {(links.convertedToInvoices ?? []).map((doc) => (
                <Pressable
                  key={doc.id}
                  onPress={() => router.push(routes.invoiceDetail(doc.id))}
                  accessibilityRole="link"
                  className={`justify-center ${TAP_TARGET_MIN_H}`}
                >
                  <Text size="sm" className="text-primary">
                    {doc.status === "cancelled"
                      ? t("invoices.links.convertedToCancelled", {
                          number: doc.invoiceNumber || t("invoices.status.draft"),
                        })
                      : t("invoices.links.convertedTo", {
                          number: doc.invoiceNumber || t("invoices.status.draft"),
                        })}
                  </Text>
                </Pressable>
              ))}
            </VStack>
          </Card>
        ) : null}

        <InvoicePdfPreview
          source={{ kind: "saved", invoiceId: invoice.id, version: invoice.updatedAt }}
          filename={`${invoice.invoiceNumber || "invoice"}.pdf`}
          openLabel={t("invoices.list.pdfAction")}
          openTestID="invoice-preview-download-pdf"
          height={isDesktop ? 900 : 560}
        />

        {message ? (
          <Card className="border-primary-line bg-primary-wash p-3">
            <Text size="sm">{message}</Text>
          </Card>
        ) : null}

        {/* A finalized (non-draft) invoice is a legal document once it has
            a real number — Áfa tv. 169. § means it can never be deleted
            again, only sztornózva. A draft has no number yet, so it stays
            freely deletable. A finalized proforma (díjbekérő) is neither:
            storno explicitly refuses proforma documents (see
            lib/invoices/storno-handler.ts), so there is nothing safe to
            offer here once it's been sent — no DangerZone at all. */}
        {finalized && !isProforma ? (
          <DangerZone title={t("invoices.detail.dangerZone")} description={t("invoices.detail.dangerZoneHint")}>
            <Button
              variant="danger"
              className="self-start"
              disabled={busy === "storno" || invoice.status === "cancelled"}
              onPress={() => void handleStorno()}
            >
              <ButtonText>{t("invoices.storno")}</ButtonText>
            </Button>
          </DangerZone>
        ) : !finalized ? (
          <DangerZone title={t("invoices.detail.dangerZone")} description={t("invoices.detail.dangerZoneHint")}>
            <Button
              variant="danger"
              className="self-start"
              disabled={busy === "delete"}
              onPress={() => void handleDelete()}
            >
              <ButtonText>{t("invoices.detail.deleteAction")}</ButtonText>
            </Button>
          </DangerZone>
        ) : null}
      </VStack>
      <MakeRecurringSheet invoice={recurringOpen ? invoice : null} onClose={() => setRecurringOpen(false)} />
    </ScreenLayout>
  );
}
