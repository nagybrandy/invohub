// components/recurring/RecurringList.tsx
// The recurring-invoice list (RecurringList / RecurringMobile artboards): a table
// on desktop, cards on phones (DataTable switches on its own measured width).
// Loading and the empty state are early returns - never a FlatList
// ListEmptyComponent (AGENTS.md §3). Actions: pause / resume, edit, delete; the
// amber "N kimaradt alkalom" badge is a real 44 px button.
import { Pause, Pencil, Play, Repeat, Trash2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { DataTable, type Column } from "@/components/layout/DataTable";
import { StateView } from "@/components/layout/StateView";
import { RecurringStatusChip } from "@/components/recurring/RecurringStatusChip";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { formatDateOnly } from "@/lib/dates/format";
import { formatCurrency } from "@/lib/invoices/calculations";
import type { Invoice } from "@/lib/invoices/types";
import type { RecurringTemplate } from "@/lib/recurring/client-types";
import { cadenceLabel, nextRunLabel } from "@/lib/recurring/format";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";

export type RecurringListProps = {
  templates: RecurringTemplate[];
  loading: boolean;
  /** Viewers read only: no row actions. */
  canWrite: boolean;
  /** Budapest day, for the "N nap múlva" sub-label. */
  today: string;
  onPause: (template: RecurringTemplate) => void;
  onResume: (template: RecurringTemplate) => void;
  onEdit: (template: RecurringTemplate) => void;
  onDelete: (template: RecurringTemplate) => void;
  onOpenMissed: (template: RecurringTemplate) => void;
  onOpenInvoices: () => void;
};

function IconAction({ id, label, onPress, children }: { id: string; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center rounded-control data-[hover=true]:bg-neutral-wash"
    >
      {children}
    </Pressable>
  );
}

export function RecurringList({
  templates,
  loading,
  canWrite,
  today,
  onPause,
  onResume,
  onEdit,
  onDelete,
  onOpenMissed,
  onOpenInvoices,
}: RecurringListProps) {
  const { t, i18n } = useTranslation();
  const icons = useIconColors();

  if (loading) return <StateView kind="loading" />;

  if (templates.length === 0) {
    return (
      <Box className="overflow-hidden rounded-card bg-surface shadow-card" testID="recurring-empty">
        <StateView
          kind="empty"
          icon={Repeat}
          title={t("recurring.empty.title")}
          description={t("recurring.empty.body")}
          action={
            <Button variant="secondary" testID="recurring-empty-open-invoices" onPress={onOpenInvoices}>
              <ButtonText>{t("recurring.openInvoices")}</ButtonText>
            </Button>
          }
        />
      </Box>
    );
  }

  const money = (tpl: RecurringTemplate) => formatCurrency(Number(tpl.grossTotal), tpl.currency as Invoice["currency"]);

  const nextRun = (tpl: RecurringTemplate, prefix: string) => {
    const main = tpl.status === "active" && tpl.nextRunDate ? formatDateOnly(tpl.nextRunDate) : "–";
    const sub =
      tpl.status === "active" && tpl.nextRunDate
        ? nextRunLabel(tpl.nextRunDate, today, t)
        : tpl.status === "paused"
          ? tpl.pausedReason === "partner_missing"
            ? t("recurring.pausedPartnerMissing")
            : t("recurring.status.paused")
          : tpl.maxOccurrences != null
            ? t("recurring.runsDone", { created: tpl.occurrencesCreated, max: tpl.maxOccurrences })
            : t("recurring.status.finished");
    return (
      <Box className="min-w-0 gap-0.5">
        <Text className="text-sm font-semibold text-ink">{main}</Text>
        <Text className={type.meta}>{sub}</Text>
        {tpl.missedPeriods.length > 0 ? <MissedBadge tpl={tpl} id={`${prefix}-missed-${tpl.id}`} onPress={() => onOpenMissed(tpl)} /> : null}
      </Box>
    );
  };

  const actions = (tpl: RecurringTemplate, prefix: string) =>
    canWrite ? (
      <Box className="flex-row">
        {tpl.status === "active" ? (
          <IconAction id={`${prefix}-pause-${tpl.id}`} label={t("recurring.actions.pause")} onPress={() => onPause(tpl)}>
            <Pause size={18} color={icons.muted} />
          </IconAction>
        ) : null}
        {tpl.status === "paused" ? (
          <IconAction id={`${prefix}-resume-${tpl.id}`} label={t("recurring.actions.resume")} onPress={() => onResume(tpl)}>
            <Play size={18} color={icons.primary} />
          </IconAction>
        ) : null}
        {tpl.status !== "finished" ? (
          <IconAction id={`${prefix}-edit-${tpl.id}`} label={t("recurring.actions.edit")} onPress={() => onEdit(tpl)}>
            <Pencil size={18} color={icons.muted} />
          </IconAction>
        ) : null}
        <IconAction id={`${prefix}-delete-${tpl.id}`} label={t("recurring.actions.delete")} onPress={() => onDelete(tpl)}>
          <Trash2 size={18} color={icons.muted} />
        </IconAction>
      </Box>
    ) : null;

  const columns: Column<RecurringTemplate>[] = [
    {
      key: "partner",
      header: t("recurring.columns.partner"),
      render: (tpl) => (
        <Box className="min-w-0 gap-0.5">
          <Text className="text-sm font-semibold text-ink">{tpl.clientName}</Text>
          <Text className={type.meta} numberOfLines={1}>
            {tpl.lineItems[0]?.description ?? ""}
          </Text>
        </Box>
      ),
    },
    {
      key: "schedule",
      header: t("recurring.columns.schedule"),
      render: (tpl) => (
        <Box className="min-w-0 gap-0.5">
          <Text className="text-sm font-semibold text-ink">{t(`recurring.frequency.${tpl.frequency}`)}</Text>
          <Text className={type.meta}>{cadenceLabel(tpl, t, i18n.language)}</Text>
        </Box>
      ),
    },
    { key: "next", header: t("recurring.nextRun"), render: (tpl) => nextRun(tpl, "row") },
    { key: "gross", header: t("recurring.columns.gross"), width: 130, numeric: true, render: (tpl) => money(tpl) },
    { key: "status", header: t("recurring.columns.status"), width: 130, render: (tpl) => <RecurringStatusChip status={tpl.status} /> },
    { key: "actions", header: t("recurring.columns.actions"), width: 150, align: "right", render: (tpl) => actions(tpl, "row") },
  ];

  return (
    <DataTable
      columns={columns}
      rows={templates}
      keyExtractor={(tpl) => tpl.id}
      renderMobile={(tpl) => (
        <Box testID={`recurring-card-${tpl.id}`} className="gap-3 border-b border-line p-4">
          <Box className="flex-row items-start justify-between gap-3">
            <Box className="min-w-0 flex-1 gap-0.5">
              <Text className="text-sm font-semibold text-ink">{tpl.clientName}</Text>
              <Text className={type.meta} numberOfLines={1}>
                {tpl.lineItems[0]?.description ?? ""}
              </Text>
            </Box>
            <RecurringStatusChip status={tpl.status} />
          </Box>
          <Box className="flex-row items-end justify-between gap-3">
            <Box className="min-w-0 gap-0.5">
              <Text className="text-sm font-semibold text-ink">{t(`recurring.frequency.${tpl.frequency}`)}</Text>
              <Text className={type.meta}>{cadenceLabel(tpl, t, i18n.language)}</Text>
            </Box>
            <Text className={`${type.money} text-sm font-semibold text-ink`}>{money(tpl)}</Text>
          </Box>
          <Box className="gap-0.5">
            <Text className={type.meta}>{t("recurring.nextRun")}</Text>
            {nextRun({ ...tpl, missedPeriods: [] }, "card")}
          </Box>
          {tpl.missedPeriods.length > 0 ? (
            <Pressable
              testID={`card-missed-${tpl.id}`}
              accessibilityRole="button"
              onPress={() => onOpenMissed(tpl)}
              className="min-h-11 w-full items-center justify-center rounded-control bg-warn-wash px-3"
            >
              <Text className="text-sm font-semibold text-warn">
                {t("recurring.missed.badge", { count: tpl.missedPeriods.length })} · {t("recurring.missed.badgeOpen")}
              </Text>
            </Pressable>
          ) : null}
          {actions(tpl, "card")}
        </Box>
      )}
    />
  );
}

function MissedBadge({ tpl, id, onPress }: { tpl: RecurringTemplate; id: string; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={`${t("recurring.missed.badge", { count: tpl.missedPeriods.length })} · ${t("recurring.missed.badgeOpen")}`}
      onPress={onPress}
      className="min-h-11 flex-row items-center self-start rounded-pill bg-warn-wash px-3"
    >
      <Text className="text-xs font-semibold text-warn">{t("recurring.missed.badge", { count: tpl.missedPeriods.length })}</Text>
    </Pressable>
  );
}
