// components/billing/PlanLimitNotice.tsx
// Composer banner (E2) shown when the monthly limit is reached, plus the
// header usage chip (E1). Read-only roles get no upgrade button and the text
// names who can change the plan.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { formatBillingDate } from "@/lib/billing/format";
import type { ComposerLimit } from "@/lib/billing/composer-limit";

export function PlanLimitNotice({ limit, onCompare }: { limit: ComposerLimit; onCompare: () => void }) {
  const { t, i18n } = useTranslation();
  if (!limit.blocked || limit.limit === null) return null;
  const date = limit.resetsAt ? formatBillingDate(limit.resetsAt, i18n?.language ?? "hu") : "";
  const values = { limit: limit.limit, date };
  return (
    <Box testID="composer-plan-limit-notice" accessibilityRole="alert" className="mb-2 gap-1 rounded-card bg-warn-wash px-4 py-3">
      <Text className="text-sm font-bold text-warn">
        {t(limit.canUpgrade ? "subscription.composer.limit.title" : "subscription.composer.limit.titleAccount", values)}
      </Text>
      <Text className="text-[13px] text-warn">
        {t(limit.canUpgrade ? "subscription.composer.limit.body" : "subscription.composer.limit.bodyReadOnly", values)}
      </Text>
      {limit.canUpgrade ? (
        <Box className="mt-2 flex-row">
          <Button testID="composer-plan-limit-compare" size="form" onPress={onCompare}>
            <ButtonText>{t("subscription.action.compare")}</ButtonText>
          </Button>
        </Box>
      ) : null}
    </Box>
  );
}

export function UsageChip({ limit, onPress }: { limit: ComposerLimit; onPress: () => void }) {
  const { t } = useTranslation();
  if (!limit.chip) return null;
  const tone = limit.chip.tone === "red" ? "bg-err-wash text-err" : "bg-warn-wash text-warn";
  return (
    <Box className="flex-row items-center gap-2" testID="composer-usage-chip">
      <Text className={`rounded-pill px-2.5 py-1 text-xs font-bold ${tone}`}>
        {t("subscription.usage.chip", { used: limit.chip.used, limit: limit.chip.limit })}
      </Text>
      <Pressable accessibilityRole="link" onPress={onPress} className="min-h-11 justify-center" testID="composer-usage-chip-link">
        <Text className="text-[13px] font-semibold text-primary">{t("subscription.action.plans")}</Text>
      </Pressable>
    </Box>
  );
}
