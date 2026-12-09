// components/billing/UsageMeter.tsx
// Label, used / limit, bar and caption. Unlimited: text only, no progressbar.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import { meterTone } from "@/lib/billing/format";
import { type } from "@/lib/ui/type";

const FILL = { blue: "bg-primary", amber: "bg-warn", red: "bg-err" } as const;

export function UsageMeter({
  label,
  used,
  limit,
  enforced,
  caption,
  testID,
}: {
  label: string;
  used: number;
  limit: number | null;
  enforced: boolean;
  caption?: string;
  testID?: string;
}) {
  const { t } = useTranslation();
  if (limit === null) {
    return (
      <Box testID={testID} className="gap-1">
        <Text className={type.itemTitle}>{label}</Text>
        <Text className={type.body}>{t("subscription.usage.noLimit", { count: used })}</Text>
        {caption ? <Text className={type.meta}>{caption}</Text> : null}
      </Box>
    );
  }
  const tone = meterTone(used, limit, enforced);
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  const text = t("subscription.usage.count", { used, limit });
  return (
    <Box testID={testID} className="gap-2">
      <Box className="flex-row items-baseline justify-between gap-3">
        <Text className={type.itemTitle}>{label}</Text>
        <Text className={`${type.body} font-semibold tabular-nums`}>{text}</Text>
      </Box>
      <Box
        testID={testID ? `${testID}-bar` : undefined}
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: limit, now: Math.min(used, limit), text: `${used} / ${limit}` }}
        className="h-2 w-full overflow-hidden rounded-pill bg-line"
      >
        <Box testID={testID ? `${testID}-fill-${tone}` : undefined} className={`h-2 rounded-pill ${FILL[tone]}`} style={{ width: `${pct}%` }} />
      </Box>
      {caption ? <Text className={type.meta}>{caption}</Text> : null}
    </Box>
  );
}
