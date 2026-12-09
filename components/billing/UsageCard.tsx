// components/billing/UsageCard.tsx
// Dashboard card "Havi keret" (E4). Renders nothing unless limits are
// enforced AND the effective plan has a document limit (so: not while
// enforcement is off, not for unlimited or grandfathered accounts).
import * as React from "react";
import { useTranslation } from "react-i18next";
import { UsageMeter } from "@/components/billing/UsageMeter";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import type { BillingStatus } from "@/lib/billing/view";
import { type } from "@/lib/ui/type";

export function UsageCard({ status, onOpen }: { status: BillingStatus | null | undefined; onOpen: () => void }) {
  const { t } = useTranslation();
  if (!status?.enforcement) return null;
  const docs = status.usage.documents;
  if (docs.limit === null) return null;
  return (
    <Box testID="dashboard-usage-card" className="max-w-[360px] gap-3 rounded-card border border-line bg-surface p-4">
      <Text className={type.sectionTitle}>{t("subscription.usage.cardTitle")}</Text>
      <UsageMeter label={t("subscription.usage.documents")} used={docs.used} limit={docs.limit} enforced />
      <Pressable accessibilityRole="link" onPress={onOpen} className="min-h-11 justify-center" testID="dashboard-usage-card-open">
        <Text className="text-sm font-semibold text-primary">{t("subscription.action.open")}</Text>
      </Pressable>
    </Box>
  );
}
