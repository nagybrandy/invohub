// components/receipts/ReceiptStatusChip.tsx
// The receipt's cancellation state as the shared status pill (same look as
// InvoiceStatusChip, tokens.md §6.4): "Sztornózva" on a cancelled original,
// "Sztornó nyugta" on the cancelling receipt, nothing on a plain receipt.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import { STATUS_VISUALS } from "@/lib/invoices/status-visuals";

export type ReceiptStatusChipProps = {
  receipt: { stornoOfReceiptId?: string | null; cancelledAt?: string | null };
};

export function ReceiptStatusChip({ receipt }: ReceiptStatusChipProps) {
  const { t } = useTranslation();
  const labelKey = receipt.stornoOfReceiptId
    ? "receipts.status.storno"
    : receipt.cancelledAt
      ? "receipts.status.cancelled"
      : null;
  if (!labelKey) return null;

  const visual = STATUS_VISUALS.cancelled;
  return (
    <Box
      testID="receipt-status-chip"
      className={`self-start rounded-pill px-[9px] py-[2px] ${visual.chip}`}
    >
      <Text className={`text-xs ${visual.text}`}>{t(labelKey)}</Text>
    </Box>
  );
}
