// components/dashboard/OutstandingCard.tsx
// Kintlévőség hero card (tokens.md §6.16): the outstanding amount, how many
// invoices that is, and a split bar of "not due yet" (primary) against
// "overdue" (err). Bar segments and legend rows are buttons that open the
// matching filtered invoice list. Since the 2026-12 brand pass the card sits on
// the navy brand surface with the ribbon backdrop (BrandRibbons), so its inks
// are the on-navy ones (white, navy-ink, cornflower, a light error red).
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { BrandRibbons } from "@/components/marketing/BrandRibbons";
import { splitMoney } from "@/lib/dashboard/money-parts";
import { splitOutstanding } from "@/lib/dashboard/todo-summary";
import { formatCurrency } from "@/lib/invoices/calculations";
import { type } from "@/lib/ui/type";

/** Section title inks on navy (type.sectionTitle with white instead of ink). */
const ON_NAVY_TITLE = "font-heading text-base phone:text-[15px] font-bold leading-[1.2] text-white";
/** Overdue on navy: a light red that keeps 4.5:1 against the navy surface. */
const OVERDUE_BG = "bg-[#FF8A8A]";
const OVERDUE_TEXT = "text-[#FFB4B4]";

export type OutstandingCardProps = {
  outstanding: number;
  overdueTotal: number;
  /** Number of unpaid (outstanding) invoices. */
  outstandingCount: number;
  overdueCount: number;
  /** "2026. 11. 03." */
  asOf: string;
  loading?: boolean;
  /** Extra classes for the card (the wide grid passes "flex-1" so it fills the row's height). */
  className?: string;
  /** Opens the list of outstanding invoices (legend-less fallback and the hero number). */
  onOpenAll: () => void;
  onOpenNotDue: () => void;
  onOpenOverdue: () => void;
};

export function OutstandingCard({
  outstanding,
  overdueTotal,
  outstandingCount,
  overdueCount,
  asOf,
  loading = false,
  className = "",
  onOpenAll,
  onOpenNotDue,
  onOpenOverdue,
}: OutstandingCardProps) {
  const { t } = useTranslation();
  const split = splitOutstanding({ outstanding, overdueTotal, outstandingCount, overdueCount });
  const money = splitMoney(formatCurrency(outstanding, "HUF"));
  const bothSegments = split.notDueShare > 0 && split.overdueShare > 0;

  return (
    <Card
      testID="dashboard-outstanding"
      className={`on-navy relative gap-0 overflow-hidden border-0 bg-navy px-[22px] py-4 phone:px-4 ${className}`}
    >
      <BrandRibbons id="dashboard-outstanding" intensity={0.85} testID="dashboard-outstanding-ribbons" />
      <HStack className="relative items-baseline justify-between gap-3">
        <Heading className={ON_NAVY_TITLE}>{t("dashboard.kpi.outstanding")}</Heading>
        <Text className="text-xs text-navy-ink">{t("home.outstanding.asOf", { date: asOf })}</Text>
      </HStack>

      {loading ? (
        <VStack testID="dashboard-outstanding-skeleton" space="sm" className="relative mt-4">
          <Box className="h-8 w-48 animate-pulse rounded bg-white/15" />
          <Box className="h-4 w-28 animate-pulse rounded bg-white/15" />
          <Box className="mt-5 h-4 w-full animate-pulse rounded-full bg-white/15" />
        </VStack>
      ) : (
        <>
          <Pressable
            testID="dashboard-outstanding-open-all"
            accessibilityRole="button"
            accessibilityLabel={t("home.outstanding.openAll")}
            onPress={onOpenAll}
            className="relative mt-3 justify-center self-start phone:min-h-11 data-[hover=true]:opacity-80"
          >
            <HStack className="items-baseline gap-1.5">
              <Text className={`${type.heroNumber} text-white`} testID="dashboard-outstanding-amount">
                {money.value}
              </Text>
              {money.unit ? <Text className="text-base font-semibold text-navy-ink">{money.unit}</Text> : null}
            </HStack>
          </Pressable>
          <Text className="relative mt-0.5 text-[13px] text-navy-ink" testID="dashboard-outstanding-count">
            {outstandingCount > 0
              ? t("home.outstanding.unpaidCount", { count: outstandingCount })
              : t("home.outstanding.none")}
          </Text>

          {split.hasBar ? (
            <HStack testID="dashboard-outstanding-bar" className="relative mt-4 h-3 gap-[3px]">
              {split.notDueShare > 0 ? (
                <Pressable
                  testID="dashboard-outstanding-segment-not-due"
                  accessibilityRole="button"
                  accessibilityLabel={t("home.outstanding.openNotDue")}
                  onPress={onOpenNotDue}
                  style={{ flexGrow: split.notDueShare, flexBasis: 0, minWidth: 10 }}
                  className={`h-3 bg-cornflower data-[hover=true]:opacity-90 ${
                    bothSegments ? "rounded-l-[6px] rounded-r-[3px]" : "rounded-[6px]"
                  }`}
                />
              ) : null}
              {split.overdueShare > 0 ? (
                <Pressable
                  testID="dashboard-outstanding-segment-overdue"
                  accessibilityRole="button"
                  accessibilityLabel={t("home.outstanding.openOverdue")}
                  onPress={onOpenOverdue}
                  style={{ flexGrow: split.overdueShare, flexBasis: 0, minWidth: 10 }}
                  className={`h-3 ${OVERDUE_BG} data-[hover=true]:opacity-90 ${
                    bothSegments ? "rounded-l-[3px] rounded-r-[6px]" : "rounded-[6px]"
                  }`}
                />
              ) : null}
            </HStack>
          ) : outstanding > 0 ? (
            <Box testID="dashboard-outstanding-bar-empty" className="relative mt-4 h-3 rounded-[6px] bg-white/15" />
          ) : null}

          {outstanding > 0 ? (
          <HStack className="relative mt-2 flex-wrap gap-x-6 gap-y-0.5">
            <LegendRow
              testID="dashboard-outstanding-legend-not-due"
              dotClass="bg-cornflower"
              label={t("home.outstanding.notDue")}
              amount={formatCurrency(split.notDue, "HUF")}
              amountClass="text-white"
              count={t("home.outstanding.invoiceCount", { count: split.notDueCount })}
              onPress={onOpenNotDue}
              accessibilityLabel={t("home.outstanding.openNotDue")}
            />
            <LegendRow
              testID="dashboard-outstanding-legend-overdue"
              dotClass={OVERDUE_BG}
              label={t("home.outstanding.overdue")}
              amount={formatCurrency(split.overdue, "HUF")}
              amountClass={OVERDUE_TEXT}
              count={t("home.outstanding.invoiceCount", { count: split.overdueCount })}
              onPress={onOpenOverdue}
              accessibilityLabel={t("home.outstanding.openOverdue")}
            />
          </HStack>
          ) : null}
        </>
      )}
    </Card>
  );
}

function LegendRow({
  testID,
  dotClass,
  label,
  amount,
  amountClass,
  count,
  onPress,
  accessibilityLabel,
}: {
  testID: string;
  dotClass: string;
  label: string;
  amount: string;
  amountClass: string;
  count: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className="min-h-[28px] justify-center rounded-control data-[hover=true]:opacity-80"
    >
      <HStack className="flex-wrap items-center gap-x-2 gap-y-0.5">
        <Box className={`h-[9px] w-[9px] rounded-full ${dotClass}`} />
        <Text className="text-[13px] text-white">
          {label} <Text className={`text-[13px] font-semibold ${amountClass} ${type.money}`}>{amount}</Text>
        </Text>
        <Text className="text-xs text-navy-ink">{count}</Text>
      </HStack>
    </Pressable>
  );
}
