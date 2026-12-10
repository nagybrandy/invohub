// components/recurring/RecurringStatusChip.tsx
// Status pill of a schedule: text always, colour only as reinforcement.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import type { RecurringStatus } from "@/lib/recurring/client-types";

const TONE: Record<RecurringStatus, { bg: string; fg: string }> = {
  active: { bg: "bg-ok-wash", fg: "text-ok" },
  paused: { bg: "bg-warn-wash", fg: "text-warn" },
  finished: { bg: "bg-neutral-wash", fg: "text-muted-ink" },
};

export function RecurringStatusChip({ status }: { status: RecurringStatus }) {
  const { t } = useTranslation();
  const tone = TONE[status];
  return (
    <Box testID="recurring-status-chip" className={`self-start rounded-pill px-[9px] py-[2px] ${tone.bg}`}>
      <Text className={`text-xs font-semibold ${tone.fg}`}>{t(`recurring.status.${status}`)}</Text>
    </Box>
  );
}
