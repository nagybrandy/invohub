// components/billing/PlanComparison.tsx
// "Csomagok": interval toggle, one stacked card per plan (same layout at every
// width, so no horizontal scrolling), then the feature rows from
// comparisonRows(). Coming-soon rows get one "Hamarosan" chip and no values.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react-native";
import { Chip } from "@/components/billing/CurrentPlanCard";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Text } from "@/components/ui/text";
import { comparisonRows, planPriceLine, type Cell } from "@/lib/billing/comparison";
import { ctaFor } from "@/lib/billing/cta";
import { formatHuf } from "@/lib/billing/format";
import { PLAN_IDS, PLANS, type BillingInterval, type PaidPlanId, type PlanId } from "@/lib/billing/plans";
import type { BillingStatus } from "@/lib/billing/view";
import { FEATURE_STATUS } from "@/lib/features/status";
import { type } from "@/lib/ui/type";

export function PlanComparison({
  status,
  interval,
  onInterval,
  pending,
  onCheckout,
  onPortal,
  native = false,
  locked = false,
}: {
  status: BillingStatus | null;
  interval: BillingInterval;
  onInterval: (i: BillingInterval) => void;
  pending: string | null;
  onCheckout: (plan: PaidPlanId, interval: BillingInterval) => void;
  onPortal: () => void;
  native?: boolean;
  /** A checkout is processing or in flight: no purchase button may be pressed (double charge). */
  locked?: boolean;
}) {
  const { t } = useTranslation();
  const rows = comparisonRows(PLANS, FEATURE_STATUS);
  const valueRows = rows.filter((r) => r.kind === "values");
  const soonRows = rows.filter((r) => r.kind === "comingSoon");
  const anyPending = pending !== null || locked;

  const cell = (c: Cell): React.ReactNode => {
    if (c.kind === "always" || (c.kind === "bool" && c.value)) {
      return (
        <Box className="flex-row items-center gap-1">
          <Check size={14} />
          <Text className={type.body}>{t("subscription.table.yes")}</Text>
        </Box>
      );
    }
    if (c.kind === "bool") return <Text className={type.meta}>{t("subscription.table.no")}</Text>;
    return <Text className={type.body}>{c.value === null ? t("subscription.table.unlimited") : c.unit === "perMonth" ? t("subscription.table.perMonth", { count: c.value }) : String(c.value)}</Text>;
  };

  const planCta = (plan: PlanId) => {
    const cta = ctaFor(status, plan, interval, native);
    const name = t(`subscription.plans.${plan}`);
    if (cta === "none") return null;
    if (cta === "soon") return <Chip tone="neutral" testID={`plan-soon-${plan}`}>{t("subscription.chip.soon")}</Chip>;
    if (cta === "current") {
      return (
        <Button testID={`plan-cta-${plan}`} variant="secondary" size="form" isDisabled accessibilityState={{ disabled: true }}>
          <ButtonText>{t("subscription.action.currentPlan")}</ButtonText>
        </Button>
      );
    }
    const key = cta === "portal" ? "portal" : `checkout:${plan}:${interval}`;
    const busy = pending === key || (cta === "portal" && pending === "portal");
    return (
      <Button
        testID={`plan-cta-${plan}`}
        variant={plan === "pro" ? "primary" : "secondary"}
        size="form"
        isDisabled={anyPending}
        accessibilityState={{ busy, disabled: anyPending }}
        accessibilityLabel={`${cta === "portal" ? t("subscription.action.changePlan") : t("subscription.action.choose", { plan: name })} ${t("subscription.action.external")}`}
        onPress={() => (cta === "portal" ? onPortal() : onCheckout(plan as PaidPlanId, interval))}
      >
        {busy ? <ButtonSpinner /> : null}
        <ButtonText>
          {busy ? t("subscription.action.redirecting") : cta === "portal" ? t("subscription.action.changePlan") : t("subscription.action.choose", { plan: name })}
        </ButtonText>
      </Button>
    );
  };

  return (
    <Box testID="subscription-plans" className="gap-4">
      <Box className="gap-1">
        <Heading accessibilityRole="header" className={type.sectionTitle}>
          {t("subscription.table.title")}
        </Heading>
        <Text className={type.meta}>{t("subscription.price.netNote")}</Text>
      </Box>
      <SegmentedControl
        testID="subscription-interval"
        fullWidth
        outlined
        accessibilityLabel={t("subscription.interval.label")}
        value={interval}
        onChange={onInterval}
        options={[
          { value: "monthly", label: t("subscription.interval.monthly"), testID: "interval-monthly" },
          { value: "yearly", label: t("subscription.interval.yearly"), testID: "interval-yearly" },
        ]}
      />
      <Box className="gap-3 tab:flex-row tab:flex-wrap">
        {PLAN_IDS.map((plan) => {
          const line = planPriceLine(plan, interval);
          const current = status?.state === "active" && status.plan === plan;
          return (
            <Box
              key={plan}
              testID={`plan-card-${plan}`}
              className={`min-w-0 gap-2 rounded-card border p-4 tab:flex-1 ${current ? "border-primary" : "border-line"}`}
            >
              <Text className="text-[15px] font-bold text-ink">{t(`subscription.plans.${plan}`)}</Text>
              <Text testID={`plan-price-${plan}`} className="font-heading text-[22px] font-bold text-ink">
                {line ? formatHuf(line.net) : t("subscription.price.free")}
              </Text>
              <Text className={type.meta}>
                {line ? t(interval === "yearly" ? "subscription.price.vatYearly" : "subscription.price.vatMonthly") : t("subscription.price.freeShort")}
              </Text>
              {line ? <Text className={type.meta}>{t("subscription.price.gross", { gross: formatHuf(line.gross) })}</Text> : null}
              {line?.monthlyEquivalentYearly ? (
                <Text className={type.meta}>{t("subscription.price.yearlyCompare", { amount: formatHuf(line.monthlyEquivalentYearly) })}</Text>
              ) : null}
              {planCta(plan)}
            </Box>
          );
        })}
      </Box>

      <Box testID="subscription-table" className="gap-3 rounded-card border border-line p-4">
        {valueRows.map((row) => (
          <Box key={row.key} testID={`table-row-${row.key}`} className="gap-1.5 border-b border-line pb-3">
            <Text className={type.itemTitle}>{t(`subscription.table.${row.key}`)}</Text>
            {row.key === "storno" ? (
              <Text className={type.body}>{t("subscription.table.stornoValue")}</Text>
            ) : row.cells.every((c) => c.kind === "always") ? (
              <Text className={type.body}>{t("subscription.table.allPlans")}</Text>
            ) : (
              <Box className="flex-row flex-wrap gap-x-4 gap-y-1">
                {row.cells.map((c, i) => (
                  <Box key={PLAN_IDS[i]} className="min-w-[110px] gap-0.5">
                    <Text className={type.meta}>{t(`subscription.plans.${PLAN_IDS[i]}`)}</Text>
                    {cell(c)}
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        ))}
        {soonRows.map((row) => (
          <Box key={row.key} testID={`table-row-${row.key}`} className="flex-row items-center justify-between gap-3">
            <Text className={type.itemTitle}>{t(`subscription.table.${row.key}`)}</Text>
            <Chip tone="neutral">{t("subscription.chip.soon")}</Chip>
          </Box>
        ))}
      </Box>

      <Box className="gap-1">
        <Text className={type.meta}>{t("subscription.foot.accountant")}</Text>
        <Text className={type.meta}>{t("subscription.foot.storno")}</Text>
        <Text className={type.meta}>{t("subscription.foot.kept")}</Text>
        {soonRows.length > 0 ? <Text className={type.meta}>{t("subscription.foot.soon")}</Text> : null}
      </Box>
    </Box>
  );
}
