// components/invoices/composer/ComposerBottomBar.tsx
// The sticky bottom bar of the composer (tokens.md §6.18): net and gross on
// the left, the actions on the right (stacked under the totals on phones).
// It also carries the first validation message, so a failed save is never
// silent when the offending field is scrolled out of view.
import * as React from "react";
import { useWindowDimensions } from "react-native";
import * as SafeArea from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { InvoiceCurrency } from "@/lib/invoices/types";
import { LAYOUT } from "@/lib/theme/layout";
import { type } from "@/lib/ui/type";

// Read the context directly (useSafeAreaInsets throws without a provider).
const NoInsets = React.createContext<{ bottom: number } | null>(null);
const InsetsContext: React.Context<{ bottom: number } | null> =
  (SafeArea as { SafeAreaInsetsContext?: React.Context<{ bottom: number } | null> }).SafeAreaInsetsContext ?? NoInsets;

export function ComposerBottomBar({
  net,
  gross,
  currency,
  netLabel,
  grossLabel,
  error,
  summary,
  children,
  testID = "composer-bottom-bar",
}: {
  /** Omitted when only a gross amount is known (a receipt's simple mode). */
  net?: number;
  gross: number;
  currency: InvoiceCurrency;
  netLabel: string;
  grossLabel: string;
  /** First blocking message, shown above the actions. */
  error?: string;
  /** PDF view: the missing-count chip / "all there" text (aria-live polite). */
  summary?: React.ReactNode;
  /** The action buttons. */
  children: React.ReactNode;
  testID?: string;
}) {
  const { t } = useTranslation();
  const phone = useWindowDimensions().width <= LAYOUT.phoneMax;
  const insets = React.useContext(InsetsContext);
  const netText = net === undefined ? null : formatCurrency(net, currency);

  const errorNode = error ? (
    <Text
      accessibilityRole="alert"
      className="max-w-[360px] text-[13px] font-semibold text-err"
      numberOfLines={2}
      testID="composer-bottom-error"
    >
      {error}
    </Text>
  ) : null;
  const summaryNode =
    !error && summary ? (
      <Box accessibilityLiveRegion="polite" testID="composer-bottom-summary">
        {summary}
      </Box>
    ) : null;
  const lead = errorNode ?? summaryNode;

  if (phone) {
    return (
      <Box
        className="relative z-20 gap-1.5 border-t border-line bg-surface px-4 pt-1.5"
        style={{ paddingBottom: 8 + (insets?.bottom ?? 0) }}
        testID={testID}
      >
        <Box className="min-h-[26px] flex-row items-center justify-between gap-2" testID="composer-bottom-row">
          {lead ?? (netText ? <Text className="text-xs text-muted-ink">{t("invoices.totals.netInline", { amount: netText })}</Text> : <Box />)}
          <Box className="flex-row items-baseline gap-2" testID="composer-bottom-totals">
            {lead && netText ? (
              <Text className="text-xs text-muted-ink">{t("invoices.totals.netInline", { amount: netText })}</Text>
            ) : null}
            <Text className="text-[13px] text-muted-ink">{t("invoices.totals.grossShort")}</Text>
            <Text className={`${type.money} text-base font-bold text-ink`} testID="composer-bottom-gross">
              {formatCurrency(gross, currency)}
            </Text>
          </Box>
        </Box>
        <HStack className="items-center gap-3" testID="composer-bottom-actions">
          {children}
        </HStack>
      </Box>
    );
  }

  return (
    <Box className="relative z-20 border-t border-line bg-surface px-4 py-3 tab:px-6" testID={testID}>
      <Box
        className="min-h-11 w-full max-w-[1400px] flex-row flex-wrap items-center gap-x-5 gap-y-2"
        testID="composer-bottom-row"
      >
        {lead ? (
          <>
            {lead}
            <Box className="h-8 w-px bg-line" />
          </>
        ) : null}
        <HStack className="gap-6" testID="composer-bottom-totals">
          {net === undefined ? null : (
            <VStack>
              <Text className="text-[13px] text-muted-ink">{netLabel}</Text>
              <Text className={`${type.money} text-base font-bold text-ink`}>{netText}</Text>
            </VStack>
          )}
          <VStack>
            <Text className="text-[13px] text-muted-ink">{grossLabel}</Text>
            <Text className={`${type.money} text-base font-bold text-ink`} testID="composer-bottom-gross">
              {formatCurrency(gross, currency)}
            </Text>
          </VStack>
        </HStack>
        <Box className="flex-1" />
        <HStack className="items-center gap-3">{children}</HStack>
      </Box>
    </Box>
  );
}
