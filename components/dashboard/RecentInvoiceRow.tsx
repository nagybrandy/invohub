// components/dashboard/RecentInvoiceRow.tsx
// Phone row of "Legutóbbi számlák" (compact pass 2026-12-07, B6): two lines in
// 64px — partner + gross amount, then "number · date" + status chip. No kebab
// menu: deleting stays on Számlák and the invoice page.
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { InvoiceStatusChip } from "@/components/invoices/InvoiceStatusChip";
import { calculateInvoiceTotals, formatCurrency } from "@/lib/invoices/calculations";
import { formatDateOnly } from "@/lib/dates/format";
import { isOverdue } from "@/lib/invoices/status-visuals";
import { hasInvoiceNumber, type Invoice } from "@/lib/invoices/types";

export function RecentInvoiceRow({
  invoice,
  now = new Date(),
  first = false,
  onPress,
}: {
  invoice: Invoice;
  now?: Date;
  /** The first row has no top rule. */
  first?: boolean;
  onPress: (invoice: Invoice) => void;
}) {
  const { t } = useTranslation();
  const amount = formatCurrency(calculateInvoiceTotals(invoice.lineItems).totalAmount, invoice.currency);
  const status = isOverdue(invoice, now) ? "overdue" : invoice.status;
  const numbered = hasInvoiceNumber(invoice);
  const meta = numbered
    ? `${invoice.invoiceNumber} · ${formatDateOnly(invoice.issueDate)}`
    : t("invoices.status.draft");

  return (
    <Pressable
      testID="dashboard-recent-row"
      accessibilityRole="button"
      accessibilityLabel={`${invoice.clientName}, ${amount}, ${t(`invoices.status.${status}`)}`}
      onPress={() => onPress(invoice)}
      className={`min-h-16 justify-center gap-1 px-4 py-2 data-[hover=true]:bg-wash2 ${first ? "" : "border-t border-line"}`}
    >
      <Box className="flex-row items-center justify-between gap-3">
        <Text numberOfLines={1} className="min-w-0 flex-1 text-[15px] font-semibold text-ink">
          {invoice.clientName}
        </Text>
        <Text numberOfLines={1} className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">
          {amount}
        </Text>
      </Box>
      <Box className="flex-row items-center justify-between gap-3">
        <Text numberOfLines={1} className="min-w-0 flex-1 text-xs text-muted-ink">
          {meta}
        </Text>
        <InvoiceStatusChip status={status} size="sm" />
      </Box>
    </Pressable>
  );
}
