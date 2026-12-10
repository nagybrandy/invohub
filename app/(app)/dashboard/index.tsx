// app/(app)/dashboard/index.tsx
// Főoldal (redesign 2026-11, SPEC §7.1; reworked 2026-12-08 after owner feedback that the page
// was empty and did not say what to do): the header ("Üdvözlünk, {name}") with the to-do
// summary, one KPI row (Kintlévőség hero, received, VAT), the "Gyors műveletek" tiles under the
// cards, then "Legutóbbi számlák" beside a side column with "Következő lépések" and the usage
// card. The assistant card left the page 2026-12-09: the AI button beside the bell opens it. No quarter
// switcher (the summary API has no period parameter). The M2M demo panel stays at the very bottom
// behind its flag.
import * as React from "react";
import { Linking, Platform, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Headphones } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { DashboardStatCard } from "@/components/dashboard/DashboardStatCard";
import { M2mDemoCard } from "@/components/dashboard/M2mDemoCard";
import { NextActionsCard, type NextActionTarget } from "@/components/dashboard/NextActionsCard";
import { OutstandingCard } from "@/components/dashboard/OutstandingCard";
import { QuickActions } from "@/components/dashboard/QuickActions";
import { RecentInvoices } from "@/components/dashboard/RecentInvoices";
import { UsageCard } from "@/components/billing/UsageCard";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { apiFetch } from "@/lib/api/client";
import { computeTodoSummary } from "@/lib/dashboard/todo-summary";
import { homeTitle } from "@/lib/dashboard/greeting";
import { useSession } from "@/lib/auth-client";
import { formatAsOfDate, formatMonthLabel } from "@/lib/dashboard/period-labels";
import { formatVatPeriodLabel } from "@/lib/dashboard/vat-period";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { InvoiceStatus } from "@/lib/invoices/types";
import { isM2mDemoCardVisible } from "@/lib/m2m/demo-flag";
import { routes } from "@/lib/navigation";
import {
  buildSupportDiagnostics,
  buildSupportMailtoUrl,
  getAppVersion,
  getSupportEmail,
} from "@/lib/support/contact";
import { breakpointForWidth, LAYOUT } from "@/lib/theme/layout";
import { useMeasuredWidth } from "@/lib/ui/use-measured-width";
import { useBankSummary } from "@/hooks/useBank";
import { useBillingStatus } from "@/hooks/useBillingStatus";
import { useDashboardSummary } from "@/hooks/useDashboardSummary";

const CURRENCY = "HUF" as const;

export default function DashboardScreen() {
  const { t, i18n } = useTranslation();
  const { data: session } = useSession();
  const { summary, draftCount, outstandingCount, loading, error, refresh } = useDashboardSummary();
  const { needsReview: bankReviewCount } = useBankSummary();
  const { status: billingStatus } = useBillingStatus();
  const { width: windowWidth } = useWindowDimensions();
  const breakpoint = breakpointForWidth(windowWidth);
  // The layout decides from its own (container) width, not the window: the
  // sidebar eats 248px, so a 1440 window gives a ~1110 container. From
  // LAYOUT.wideMin the KPIs share one row and the lower part has a side column.
  const { width: rowWidth, onLayout: onRowLayout } = useMeasuredWidth();
  const threeColumns = rowWidth >= LAYOUT.wideMin;
  const supportEmail = getSupportEmail();
  const [toastMessage, setToastMessage] = React.useState<string | null>(null);

  const today = new Date();
  const language = i18n.language;
  const vatPeriod = formatVatPeriodLabel(today, language);
  const todo = computeTodoSummary({
    navFailedCount: summary.navFailedCount,
    overdueCount: summary.overdueCount,
    draftCount,
    bankReviewCount,
  });

  function openList(status: InvoiceStatus | "all" | NextActionTarget) {
    router.push(status === "all" ? routes.invoices : routes.invoicesFiltered(status));
  }

  async function handleDeleteInvoice(id: string) {
    await apiFetch(`/api/invoices/${id}`, { method: "DELETE" });
    await refresh();
  }

  // A minimal local toast — deliberately not components/ui/toast, which
  // pulls in react-native-reanimated and (in this environment) breaks the
  // Jest worklets mock for every test that imports this screen. Same
  // pattern as InvoiceComposer and the invoices list.
  React.useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  async function handleContactSupport() {
    if (!supportEmail) return;
    const diagnostics = buildSupportDiagnostics({
      locale: i18n.language,
      platform: Platform.OS,
      appVersion: getAppVersion(),
    });
    const url = buildSupportMailtoUrl({
      email: supportEmail,
      subject: t("dashboard.support.subject"),
      body: `${t("dashboard.support.bodyIntro")}\n\n\n${t("dashboard.support.diagnosticsTitle")}\n${diagnostics}`,
    });
    try {
      await Linking.openURL(url);
    } catch {
      setToastMessage(t("dashboard.support.openFailed", { email: supportEmail }));
    }
  }

  const hero = (
    <OutstandingCard
      className={breakpoint === "wide" || threeColumns ? "flex-1" : ""}
      outstanding={summary.outstanding}
      overdueTotal={summary.overdueTotal}
      outstandingCount={outstandingCount}
      overdueCount={summary.overdueCount}
      asOf={formatAsOfDate(today, language)}
      loading={loading}
      onOpenAll={() => openList("unpaid")}
      onOpenNotDue={() => openList("unpaid")}
      onOpenOverdue={() => openList("overdue")}
    />
  );
  const receivedCard = (
    <DashboardStatCard
      testID="dashboard-stat-received"
      label={t("home.stats.received")}
      amount={formatCurrency(summary.revenue, CURRENCY)}
      sub={t("home.stats.receivedSub", {
        month: formatMonthLabel(today, language),
        count: summary.revenuePaidCount,
      })}
      loading={loading}
    />
  );
  const vatCard = (
    <DashboardStatCard
      testID="dashboard-stat-vat"
      label={t("dashboard.kpi.estimatedVat")}
      amount={formatCurrency(Math.round(summary.estimatedVat), CURRENCY)}
      sub={vatPeriod}
      info={t("dashboard.vatPeriodNote", { period: vatPeriod })}
      infoLabel={t("home.stats.vatInfoLabel")}
      loading={loading}
    />
  );

  const nextActions = (
    <NextActionsCard
      navFailedCount={summary.navFailedCount}
      overdueCount={summary.overdueCount}
      overdueTotal={summary.overdueTotal}
      draftCount={draftCount}
      bankReviewCount={bankReviewCount}
      loading={loading}
      onSelect={openList}
      onOpenInvoice={(id) => router.push(routes.invoiceDetail(id))}
      onOpenBank={() => router.push(routes.bankReview)}
    />
  );

  const recent = (
    <RecentInvoices
      invoices={summary.recentInvoices}
      loading={loading}
      onOpenInvoice={(id) => router.push(routes.invoiceDetail(id))}
      onOpenAll={() => router.push(routes.invoices)}
      onDelete={handleDeleteInvoice}
      onNewInvoice={() => router.push(routes.newInvoice)}
      error={!!error}
      onRetry={() => void refresh()}
    />
  );
  const usage = <UsageCard status={billingStatus} onOpen={() => router.push(routes.settingsSubscription)} />;

  return (
    <ScreenLayout
      header={
        <DashboardHeader
          title={homeTitle(session?.user?.name, t)}
          summary={todo}
          loading={loading}
          overflowActions={
            supportEmail
              ? [
                  {
                    label: t("dashboard.customerService"),
                    icon: Headphones,
                    onPress: () => void handleContactSupport(),
                  },
                ]
              : undefined
          }
          overflowLabel={t("nav.more")}
        />
      }
    >
      <VStack space="lg">
        <Box onLayout={onRowLayout} className="w-full" testID="dashboard-top-row">
          {threeColumns ? (
            // Container >= 1100: Kintlévőség | received | VAT, all the same height.
            <HStack className="items-stretch gap-4" testID="dashboard-grid">
              <Box className="min-w-0" style={{ flex: 1.4 }} testID="dashboard-col-outstanding">
                {hero}
              </Box>
              <Box className="min-w-0 flex-1 flex-row">{receivedCard}</Box>
              <Box className="min-w-0 flex-1 flex-row">{vatCard}</Box>
            </HStack>
          ) : breakpoint === "wide" ? (
            // < 1100 container on a wide window: hero 1.55fr beside the two
            // stat cards, which stack and stretch to the hero's height.
            <HStack className="items-stretch gap-4" testID="dashboard-grid">
              <Box className="min-w-0" style={{ flex: 1.55 }}>
                {hero}
              </Box>
              <VStack className="min-w-0 gap-4" style={{ flex: 1 }}>
                {receivedCard}
                {vatCard}
              </VStack>
            </HStack>
          ) : (
            // Narrower: the hero, then the two stat cards side by side.
            <VStack className="gap-4" testID="dashboard-grid">
              {hero}
              <HStack className="items-stretch gap-4">
                {receivedCard}
                {vatCard}
              </HStack>
            </VStack>
          )}
        </Box>

        <QuickActions onOpen={(href) => router.push(href)} />

        {threeColumns ? (
          // Recent invoices take the room; next steps and the usage card sit beside them.
          <HStack className="items-start gap-4" testID="dashboard-lower">
            <Box className="min-w-0" style={{ flex: 2 }} testID="dashboard-col-recent">
              {recent}
            </Box>
            {/* pt-2.5: the recent-invoices title row is 40 px tall (its link), this one is not: titles line up. */}
            <VStack className="min-w-0 gap-4 pt-2.5" style={{ flex: 1 }} testID="dashboard-col-side">
              {nextActions}
              {usage}
            </VStack>
          </HStack>
        ) : (
          <>
            {nextActions}
            {recent}
            {usage}
          </>
        )}

        {isM2mDemoCardVisible() ? <M2mDemoCard /> : null}
      </VStack>
      {toastMessage ? (
        <Box className="absolute left-0 right-0 top-4 z-50 items-center px-4" testID="dashboard-toast">
          <Box className="rounded-control bg-navy px-4 py-2.5 shadow-tooltip">
            <Text className="text-sm font-medium text-white">{toastMessage}</Text>
          </Box>
        </Box>
      ) : null}
    </ScreenLayout>
  );
}
