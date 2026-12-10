// components/dashboard/RecentInvoices.tsx
// "Legutóbbi számlák" (tokens.md §6.16): the title and the "Összes" link sit
// OUTSIDE the box; inside is the same list as Számlák (table when its columns
// fit, from 820px and at least invoiceListMinTableWidth; cards below).
// TODO(lists track): switch to the shared components/lists list once it has
// landed; until then this reuses InvoiceListTable / InvoiceCard.
import { FileText } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { InvoiceCard } from "@/components/invoices/InvoiceCard";
import { InvoiceListTable } from "@/components/invoices/InvoiceListTable";
import { useIconColors } from "@/lib/theme/icon-colors";
import type { Invoice } from "@/lib/invoices/types";
import { useMeasuredWidth } from "@/lib/ui/use-measured-width";
import { invoiceListMinTableWidth, shouldUseListCards } from "@/lib/lists/table-width";
import { type } from "@/lib/ui/type";

export type RecentInvoicesProps = {
  invoices: Invoice[];
  loading?: boolean;
  onOpenInvoice: (id: string) => void;
  onOpenAll: () => void;
  onDelete: (id: string) => void;
  /** The empty state's button: the first invoice. */
  onNewInvoice?: () => void;
  /** The summary failed to load: say so (with a retry) instead of "no invoices yet". */
  error?: boolean;
  onRetry?: () => void;
};

export function RecentInvoices({ invoices, loading = false, onOpenInvoice, onOpenAll, onDelete, onNewInvoice, error = false, onRetry }: RecentInvoicesProps) {
  const { t } = useTranslation();
  const icons = useIconColors();
  const { width, measured, onLayout } = useMeasuredWidth();
  // Cards until measured: a phone never flashes the wide table. The table also
  // needs room for every column: beside "Következő lépések" (and the docked
  // assistant) the box can be wider than 820 px yet too narrow for Partner.
  const asTable = measured && !shouldUseListCards(width, invoiceListMinTableWidth(false));

  // A real empty state (owner feedback 2026-12-08): what is missing and the one next step.
  // A failed load is not "no invoices": an existing user must not be told to start over.
  const empty = error ? (
    <VStack testID="dashboard-recent-error" accessibilityRole="alert" className="items-center gap-2 px-6 py-8">
      <Text className="text-center text-sm text-muted-ink">{t("home.recent.loadError")}</Text>
      {onRetry ? (
        <Button testID="dashboard-recent-retry" variant="secondary" onPress={onRetry}>
          <ButtonText>{t("home.recent.retry")}</ButtonText>
        </Button>
      ) : null}
    </VStack>
  ) : (
    <VStack testID="dashboard-recent-empty" className="items-center gap-2 px-6 py-8">
      <Box accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-11 w-11 items-center justify-center rounded-full bg-primary-wash">
        <FileText size={20} color={icons.primary} />
      </Box>
      <Text className="text-center text-base font-semibold text-ink">{t("home.recent.emptyTitle")}</Text>
      <Text className="max-w-[360px] text-center text-sm text-muted-ink">{t("home.recent.emptyBody")}</Text>
      {onNewInvoice ? (
        <Button testID="dashboard-recent-empty-cta" className="mt-2" onPress={onNewInvoice}>
          <ButtonText>{t("home.recent.emptyCta")}</ButtonText>
        </Button>
      ) : null}
    </VStack>
  );

  return (
    <VStack space="sm" testID="dashboard-recent">
      <HStack className="items-center justify-between gap-3">
        <Heading className={type.sectionTitle}>{t("dashboard.recentInvoices")}</Heading>
        <Pressable
          testID="dashboard-recent-all"
          accessibilityRole="link"
          accessibilityLabel={t("home.recent.allA11y")}
          onPress={onOpenAll}
          className="min-h-10 justify-center px-1 data-[hover=true]:opacity-80"
        >
          <Text className="text-sm font-semibold text-primary">{t("home.recent.all")}</Text>
        </Pressable>
      </HStack>

      <Box onLayout={onLayout} className="w-full">
        {asTable ? (
          <InvoiceListTable
            invoices={invoices}
            loading={loading}
            onRowPress={(invoice) => onOpenInvoice(invoice.id)}
            menuItemsFor={() => []}
            hideRowMenu
            layout="table"
            empty={empty}
          />
        ) : loading && invoices.length === 0 ? (
          <Box testID="dashboard-recent-loading" className="h-24 animate-pulse rounded-card bg-surface" />
        ) : invoices.length === 0 ? (
          <Box className="rounded-card bg-surface">{empty}</Box>
        ) : (
          <VStack space="sm">
            {invoices.map((invoice) => (
              <InvoiceCard
                key={invoice.id}
                invoice={invoice}
                onDelete={onDelete}
                onPress={(inv) => onOpenInvoice(inv.id)}
              />
            ))}
          </VStack>
        )}
      </Box>
    </VStack>
  );
}
