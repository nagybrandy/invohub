// components/marketing/PricingPage.tsx
// The public pricing page (/arak, /pricing): plan cards with a monthly/yearly
// toggle, then the comparison table. Amounts come from PLANS via
// planPriceLine(); rows come from comparisonRows() with FEATURE_STATUS, so a
// feature that is not live shows only a "coming soon" badge. Paid plans cannot
// be bought here: every CTA leads to registration.
import * as React from "react";
import { ScrollView } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { useSession } from "@/lib/auth-client";
import { Check, Minus } from "lucide-react-native";
import { PublicPage } from "@/components/marketing/PublicPage";
import { landingLayout, landingType } from "@/components/marketing/landing-theme";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Text } from "@/components/ui/text";
import { comparisonRows, planPriceLine, type Cell } from "@/lib/billing/comparison";
import { formatHuf } from "@/lib/billing/format";
import { PLAN_IDS, PLANS, type BillingInterval, type PlanId } from "@/lib/billing/plans";
import { FEATURE_STATUS } from "@/lib/features/status";
import { routes } from "@/lib/navigation";
import { useIconColors } from "@/lib/theme/icon-colors";

const FEATURE_COL = "w-[220px] shrink-0";
const PLAN_COL = "w-[120px] shrink-0 items-center";

export function PricingScreen() {
  const { t } = useTranslation();
  const icons = useIconColors();
  const [interval, setInterval] = React.useState<BillingInterval>("monthly");
  const rows = comparisonRows(PLANS, FEATURE_STATUS);
  const { data: session } = useSession();
  // Signed out: register first. Signed in: a paid plan goes to Előfizetés (web checkout)
  // with the interval already chosen here; the free plan just opens the app.
  const choose = (plan: PlanId) => {
    if (!session) return router.push(routes.register);
    if (plan === "free") return router.push(routes.dashboard);
    router.push(routes.settingsSubscriptionPlans(interval));
  };

  const cellLabel = (c: Cell): string | undefined => {
    if (c.kind === "always" || (c.kind === "bool" && c.value)) return t("pricing.included");
    if (c.kind === "bool") return t("pricing.notIncluded");
    return undefined;
  };

  const cell = (rowKey: string, plan: PlanId, c: Cell): React.ReactNode => {
    if (c.kind === "always" || (c.kind === "bool" && c.value)) {
      return (
        <Box testID={`pricing-check-${rowKey}-${plan}`}>
          <Check size={18} color={icons.primary} />
        </Box>
      );
    }
    if (c.kind === "bool") {
      return (
        <Box testID={`pricing-nocheck-${rowKey}-${plan}`}>
          <Minus size={18} color={icons.muted} />
        </Box>
      );
    }
    return (
      <Text className="text-sm text-ink">
        {c.value === null ? t("subscription.table.unlimited") : c.unit === "perMonth" ? t("subscription.table.perMonth", { count: c.value }) : String(c.value)}
      </Text>
    );
  };

  return (
    <PublicPage testID="pricing-page">
      <Box className={`${landingLayout.container} gap-8 py-10 tab:py-14`}>
        <Box className="gap-3">
          <Heading accessibilityRole="header" className={landingType.h2}>
            {t("pricing.title")}
          </Heading>
          <Text className={landingType.lead}>{t("pricing.subtitle")}</Text>
          <Box testID="pricing-beta" className="rounded-card border border-line bg-wash2 p-4">
            <Text className="text-sm leading-[22px] text-ink">{t("pricing.beta")}</Text>
          </Box>
        </Box>

        <Box className="items-start gap-2">
          <SegmentedControl
            testID="pricing-interval"
            outlined
            accessibilityLabel={t("subscription.interval.label")}
            value={interval}
            onChange={setInterval}
            options={[
              { value: "monthly", label: t("subscription.interval.monthly"), testID: "pricing-interval-monthly" },
              { value: "yearly", label: t("subscription.interval.yearly"), testID: "pricing-interval-yearly" },
            ]}
          />
          {interval === "yearly" ? (
            <Text className="text-xs font-bold text-primary">{t("pricing.twoMonthsFree")}</Text>
          ) : null}
          <Text className={landingType.cardBody}>{t("subscription.price.netNote")}</Text>
        </Box>

        <Box className="gap-4 tab:flex-row tab:flex-wrap wide:flex-nowrap">
          {PLAN_IDS.map((plan) => {
            const line = planPriceLine(plan, interval);
            return (
              <Box
                key={plan}
                testID={`pricing-card-${plan}`}
                className="min-w-0 gap-2 rounded-card border border-line bg-surface p-5 tab:min-w-[240px] tab:flex-1"
              >
                <Text className={landingType.cardTitle}>{t(`subscription.plans.${plan}`)}</Text>
                <Text testID={`pricing-price-${plan}`} className="font-heading text-[26px] font-bold text-ink">
                  {line ? formatHuf(line.net) : t("subscription.price.free")}
                </Text>
                <Text className={landingType.cardBody}>
                  {line
                    ? t(interval === "yearly" ? "subscription.price.vatYearly" : "subscription.price.vatMonthly")
                    : t("subscription.price.freeShort")}
                </Text>
                {line ? (
                  <Text className={landingType.cardBody}>{t("subscription.price.gross", { gross: formatHuf(line.gross) })}</Text>
                ) : null}
                <Button
                  testID={`pricing-cta-${plan}`}
                  variant={plan === "pro" ? "primary" : "secondary"}
                  size="lg"
                  className="mt-2 w-full"
                  accessibilityLabel={`${t("pricing.cta")}: ${t(`subscription.plans.${plan}`)}`}
                  onPress={() => choose(plan)}
                >
                  <ButtonText>{t("pricing.cta")}</ButtonText>
                </Button>
              </Box>
            );
          })}
        </Box>
        <Text className={landingType.cardBody}>{t("pricing.ctaNote")}</Text>

        <Box className="gap-3">
          <Heading accessibilityRole="header" className={landingType.cardTitle}>
            {t("pricing.tableLabel")}
          </Heading>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <Box
              testID="pricing-table"
              role="table"
              accessibilityLabel={t("pricing.tableLabel")}
              className="min-w-[700px] rounded-card border border-line bg-surface"
            >
              <Box role="row" className="flex-row items-center border-b border-line p-3">
                <Box role="columnheader" className={FEATURE_COL}>
                  <Text className="text-xs font-bold uppercase text-muted-ink">{t("subscription.table.feature")}</Text>
                </Box>
                {PLAN_IDS.map((plan) => (
                  <Box key={plan} role="columnheader" className={PLAN_COL}>
                    <Text className="text-sm font-bold text-ink">{t(`subscription.plans.${plan}`)}</Text>
                  </Box>
                ))}
              </Box>
              {rows.map((row) => (
                <Box key={row.key} role="row" testID={`pricing-row-${row.key}`} className="flex-row items-center border-b border-line p-3">
                  <Box role="rowheader" className={FEATURE_COL}>
                    <Text className="text-sm text-ink">{t(`subscription.table.${row.key}`)}</Text>
                  </Box>
                  {row.kind === "comingSoon" ? (
                    PLAN_IDS.map((plan, i) => (
                      <Box key={plan} role="cell" className={PLAN_COL}>
                        <Text
                          testID={i === 0 ? `pricing-soon-${row.key}` : undefined}
                          className="rounded-pill bg-wash2 px-2.5 py-1 text-xs font-bold text-muted-ink"
                        >
                          {t("subscription.chip.soon")}
                        </Text>
                      </Box>
                    ))
                  ) : (
                    row.cells.map((c, i) => (
                      <Box key={PLAN_IDS[i]} role="cell" accessibilityLabel={cellLabel(c)} testID={`pricing-cell-${row.key}-${PLAN_IDS[i]}`} className={PLAN_COL}>
                        {cell(row.key, PLAN_IDS[i], c)}
                      </Box>
                    ))
                  )}
                </Box>
              ))}
            </Box>
          </ScrollView>
          <Text testID="pricing-limits-note" className={landingType.cardBody}>{t("pricing.limitsNote")}</Text>
          <Text className={landingType.cardBody}>{t("subscription.foot.accountant")}</Text>
          <Text className={landingType.cardBody}>{t("subscription.foot.storno")}</Text>
          {rows.some((r) => r.kind === "comingSoon") ? (
            <Text className={landingType.cardBody}>{t("subscription.foot.soon")}</Text>
          ) : null}
        </Box>
      </Box>
    </PublicPage>
  );
}
