// components/billing/BillingBanner.tsx
// One tinted banner: title, body, optional retry / dismiss. Copy lives in
// subscription.banner.<id>.{title,body}.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { Banner } from "@/lib/billing/banner";
import { formatBillingDate } from "@/lib/billing/format";
import { type } from "@/lib/ui/type";

const TONE = {
  info: ["bg-primary-wash", "text-primary-ink"],
  ok: ["bg-ok-wash", "text-ok"],
  warn: ["bg-warn-wash", "text-warn"],
  err: ["bg-err-wash", "text-err"],
  neutral: ["bg-neutral-wash", "text-ink"],
} as const;

export function BillingBanner({
  banner,
  onRetry,
  onDismiss,
  onRefresh,
  children,
}: {
  banner: Banner;
  onRetry?: () => void;
  onDismiss?: () => void;
  /** Shown on the processing banner after polling gave up. */
  onRefresh?: () => void;
  children?: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [fill, ink] = TONE[banner.tone];
  // The web-only note lives at subscription.native.*, every other banner at subscription.banner.<id>.*.
  const base = banner.id === "native" ? "subscription.native" : `subscription.banner.${banner.id}`;
  const values = {
    plan: banner.plan ? t(`subscription.plans.${banner.plan}`) : "",
    date: banner.date ? formatBillingDate(banner.date, i18n?.language ?? "hu") : "",
    limit: banner.limit ?? "",
  };
  return (
    <Box
      testID="subscription-banner"
      accessibilityRole={banner.role === "alert" ? "alert" : undefined}
      className={`gap-1 rounded-card px-4 py-3.5 ${fill}`}
    >
      <Text testID={`subscription-banner-${banner.id}`} className={`text-sm font-bold ${ink}`}>
        {t(`${base}.title`, values)}
      </Text>
      <Text className={`text-[13px] ${ink}`}>{t(`${base}.body`, values)}</Text>
      {children}
      {banner.retry || onDismiss || onRefresh ? (
        <Box className="mt-2 flex-row flex-wrap gap-2">
          {banner.retry && onRetry ? (
            <Button variant="secondary" size="sm" className="min-h-11" onPress={onRetry} testID="subscription-banner-retry">
              <ButtonText>{t("subscription.action.retry")}</ButtonText>
            </Button>
          ) : null}
          {onRefresh ? (
            <Button variant="secondary" size="sm" className="min-h-11" onPress={onRefresh} testID="subscription-banner-refresh">
              <ButtonText>{t("subscription.action.refresh")}</ButtonText>
            </Button>
          ) : null}
          {onDismiss ? (
            <Button variant="tertiary" size="sm" className="min-h-11" onPress={onDismiss} testID="subscription-banner-dismiss">
              <ButtonText className={type.meta}>{t("subscription.action.dismiss")}</ButtonText>
            </Button>
          ) : null}
        </Box>
      ) : null}
    </Box>
  );
}
