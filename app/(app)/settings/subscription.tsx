// app/(app)/settings/subscription.tsx
// Előfizetés: plan, monthly usage, Stripe payment (spec docs/plans/2026-12-05-subscription-screen.md).
// Everything is derived server-side (GET /api/billing/status); this screen
// never re-implements entitlement rules and never calls Stripe endpoints that
// could answer 503 (no keys -> "Hamarosan" chips instead of buttons).
import { FEATURE_STATUS, type FeatureStatus } from "@/lib/features/status";
import * as React from "react";
import { Platform } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { BillingBanner } from "@/components/billing/BillingBanner";
import { CurrentPlanCard } from "@/components/billing/CurrentPlanCard";
import { PlanComparison } from "@/components/billing/PlanComparison";
import { UsageMeter } from "@/components/billing/UsageMeter";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { SettingsNote, SettingsPage, SettingsSection, SettingsSheet } from "@/components/settings/SettingsSheet";
import { useBillingActions } from "@/hooks/useBillingActions";
import { useBillingStatus } from "@/hooks/useBillingStatus";
import { pickBanner } from "@/lib/billing/banner";
import { isBillingInterval, type BillingInterval } from "@/lib/billing/plans";
import type { BillingStatus } from "@/lib/billing/view";
import { settingsItemKeys } from "@/lib/settings-navigation";
import { type } from "@/lib/ui/type";

const PAID_STATES = new Set(["active", "canceling", "pastDueGrace"]);
const FLAGS = ["success", "cancelled", "portal"] as const;
type Flag = (typeof FLAGS)[number];

export default function SubscriptionSettingsScreen() {
  const { t } = useTranslation();
  const keys = settingsItemKeys("subscription");
  const native = Platform.OS !== "web";
  const params = useLocalSearchParams<{ billing?: string; interval?: string }>();
  const { status, loading, error, refetch, poll } = useBillingStatus();
  const actions = useBillingActions();

  // Capture the return flag once, then strip it so a refresh does not replay the banner.
  const [flag, setFlag] = React.useState<Flag | null>(null);
  React.useEffect(() => {
    const raw = params.billing;
    if (raw && (FLAGS as readonly string[]).includes(raw)) {
      setFlag(raw as Flag);
      router.setParams({ billing: undefined });
    }
  }, [params.billing]);

  // The public pricing page links here with ?interval= so the choice made there carries over.
  const [interval, setInterval] = React.useState<BillingInterval>(isBillingInterval(params.interval) ? params.interval : "monthly");
  const [dismissed, setDismissed] = React.useState<string | null>(null);

  const processing = flag === "success" && (!status || !PAID_STATES.has(status.state));
  const polling = React.useRef(false);
  const [pollGaveUp, setPollGaveUp] = React.useState(false);
  React.useEffect(() => {
    if (flag !== "success" || loading || polling.current || (status && PAID_STATES.has(status.state))) return;
    polling.current = true;
    void poll({ until: (s: BillingStatus) => PAID_STATES.has(s.state), everyMs: 2000, maxMs: 30000 }).then((changed) => {
      if (!changed) setPollGaveUp(true);
    });
  }, [flag, loading, status, poll]);
  const manualRefresh = () => {
    setPollGaveUp(false);
    void refetch();
  };

  const plansRef = React.useRef<unknown>(null);
  const showPlans = () => {
    const node = plansRef.current as { scrollIntoView?: (o: unknown) => void } | null;
    node?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  const banner = pickBanner(status, {
    loadError: Boolean(error) && !status,
    checkoutError: actions.error,
    returnFlag: flag,
    processing,
    native,
  });
  const showBanner = banner && dismissed !== banner.id ? banner : null;
  const retry = () => {
    actions.clearError();
    void refetch();
  };

  const docs = status?.usage.documents;
  const aiMessages = status?.usage.aiMessages;
  const pct = docs && docs.limit ? docs.used / docs.limit : 0;
  const caption = (() => {
    if (!status || !docs) return undefined;
    if (!status.enforcement && docs.limit !== null && docs.used > docs.limit) {
      return t("subscription.usage.overNotEnforced", { limit: docs.limit });
    }
    if (status.enforcement && docs.limit !== null && !status.limitReached && pct >= 0.8) {
      return t("subscription.usage.remaining", { count: docs.limit - docs.used });
    }
    return undefined;
  })();

  return (
    <SettingsPage title={t(keys.title)} lead={t(keys.lead)} testID="subscription-page">
      {showBanner ? (
        <BillingBanner
          banner={showBanner}
          onRetry={retry}
          onRefresh={showBanner.id === "processing" && pollGaveUp ? manualRefresh : undefined}
          onDismiss={flag ? () => setDismissed(showBanner.id) : undefined}
        />
      ) : null}

      {loading && !status ? (
        <Box testID="subscription-skeleton" className="h-40 rounded-card bg-neutral-wash" />
      ) : status ? (
        <SettingsSheet>
          <SettingsSection title={t("subscription.current.title")}>
            <CurrentPlanCard
              status={status}
              pending={actions.pending}
              native={native}
              onPortal={() => void actions.openPortal()}
              onCompare={showPlans}
            />
          </SettingsSection>

          <SettingsSection title={t("subscription.usage.title")}>
            {docs ? (
              <UsageMeter
                testID="usage-documents"
                label={t("subscription.usage.documents")}
                used={docs.used}
                limit={docs.limit}
                enforced={status.enforcement}
                caption={`${t("subscription.usage.documentsHint")} ${t("subscription.usage.stornoHint")}`}
              />
            ) : null}
            {/* AI messages only once the assistant is a shipped feature (lib/features/status.ts). */}
            {aiMessages && (FEATURE_STATUS.aiAssistant as FeatureStatus) === "live" ? (
              <UsageMeter
                testID="usage-ai-messages"
                label={t("subscription.usage.aiMessages")}
                used={aiMessages.used}
                limit={aiMessages.limit}
                enforced={status.enforcement}
              />
            ) : null}
            {caption ? <Text testID="usage-nudge" className={type.body}>{caption}</Text> : null}
            {status.canManage && caption && !native ? (
              <Pressable testID="usage-compare-hint" className="min-h-11 justify-center self-start" onPress={showPlans} accessibilityRole="link">
                <Text className={`${type.meta} font-semibold`}>{t("subscription.action.compare")}</Text>
              </Pressable>
            ) : null}
            <Text className={type.meta}>{t("subscription.usage.resets")}</Text>
          </SettingsSection>

          {/* Native apps never mention prices or the external payment flow
              (App Store guideline 3.1.1 / Play payments policy). */}
          {native ? null : (
          <SettingsSection title={t("subscription.payment.title")}>
            <Text testID="payment-note" className={type.body}>
              {status.hasCustomer && !native ? t("subscription.payment.portal") : t("subscription.payment.none")}
            </Text>
            <SettingsNote tone="info" testID="payment-receipt-note">
              {t("subscription.payment.receipt")}
            </SettingsNote>
          </SettingsSection>
          )}
        </SettingsSheet>
      ) : null}

      {native ? null : (
      <Box
        ref={plansRef as never}
        nativeID="plans"
        testID="subscription-plans-section"
        className="rounded-card border border-line bg-surface p-4 tab:p-6"
      >
        <PlanComparison
          status={status}
          interval={interval}
          onInterval={setInterval}
          pending={actions.pending}
          native={native}
          locked={processing}
          onCheckout={(plan, i) => void actions.startCheckout(plan, i)}
          onPortal={() => void actions.openPortal()}
        />
        {status?.canManage && status.configured && !native ? (
          <Text testID="handoff-note" className={`${type.meta} mt-4`}>
            {t("subscription.payment.handoff")}
          </Text>
        ) : null}
      </Box>
      )}
    </SettingsPage>
  );
}
