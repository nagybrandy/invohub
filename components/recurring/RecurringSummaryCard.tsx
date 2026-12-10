// components/recurring/RecurringSummaryCard.tsx
// Partner, first line + schedule and gross of a template - the card at the top
// of the missed-periods chooser (RecurringMissed artboard).
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { Invoice } from "@/lib/invoices/types";
import { cadenceLabel } from "@/lib/recurring/format";
import type { RecurringTemplate } from "@/lib/recurring/client-types";
import { type } from "@/lib/ui/type";

export function RecurringSummaryCard({ template }: { template: RecurringTemplate }) {
  const { t, i18n } = useTranslation();
  return (
    <Box testID="recurring-summary-card" className="flex-row items-start justify-between gap-3 rounded-card border border-line bg-wash2 p-3">
      <Box className="min-w-0 flex-1 gap-0.5">
        <Text className="text-sm font-semibold text-ink">{template.clientName}</Text>
        <Text className={type.meta} numberOfLines={1}>
          {template.lineItems[0]?.description ?? ""}
        </Text>
        <Text className={type.meta}>{cadenceLabel(template, t, i18n.language)}</Text>
      </Box>
      <Text className={`${type.money} text-sm font-semibold text-ink`}>
        {formatCurrency(Number(template.grossTotal), template.currency as Invoice["currency"])}
      </Text>
    </Box>
  );
}
