// components/recurring/RecurringScreen.tsx
// /invoices/recurring - the list of schedules plus the edit sheet, the missed-runs
// chooser and the delete confirmation. Created / dismissed outcomes show as one
// result banner above the list. `?missed=<id>` (the notification link) opens that
// template's chooser; an unknown id, or a template with nothing missed, is ignored.
import * as React from "react";
import { useRouter } from "expo-router";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { MissedChooser } from "@/components/recurring/MissedChooser";
import { RecurringList } from "@/components/recurring/RecurringList";
import { RecurringSheet, type RecurringSheetValues } from "@/components/recurring/RecurringSheet";
import { Box } from "@/components/ui/box";
import { Button, ButtonText } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useRecurringInvoices } from "@/hooks/useRecurringInvoices";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import { ApiError } from "@/lib/api/client";
import { todayBudapestIso } from "@/lib/dates/iso-day";
import { routes } from "@/lib/navigation";
import { errorKeyFor } from "@/lib/recurring/format";
import type { MissedResolution, RecurringTemplate } from "@/lib/recurring/client-types";
import { useRouteParam } from "@/lib/routing/route-param";
import { useIconColors } from "@/lib/theme/icon-colors";
import { type } from "@/lib/ui/type";
import { canWrite as roleCanWrite } from "@/lib/workspaces/permissions";

type Outcome = { created: { periodDate: string; invoiceId: string }[]; dismissed: number; alreadyHandled: number };

function Banner({
  tone,
  testID,
  icon: Icon,
  children,
  action,
}: {
  tone: "info" | "warn" | "ok";
  testID: string;
  icon: typeof Info;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const icons = useIconColors();
  const color = tone === "warn" ? icons.warn : tone === "ok" ? icons.ok : icons.primary;
  const box =
    tone === "warn" ? "border-line bg-warn-wash" : tone === "ok" ? "border-line bg-ok-wash" : "border-line bg-wash2";
  return (
    <Box testID={testID} className={`flex-row flex-wrap items-center gap-3 rounded-card border p-3 ${box}`}>
      <Icon size={18} color={color} />
      <Box className="min-w-0 flex-1">{children}</Box>
      {action}
    </Box>
  );
}

export function RecurringScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { role } = useWorkspaces();
  const canWrite = roleCanWrite(role);
  const list = useRecurringInvoices();
  const missedParam = useRouteParam("missed");
  const today = React.useMemo(() => todayBudapestIso(), []);

  const [editing, setEditing] = React.useState<RecurringTemplate | null>(null);
  const [deleting, setDeleting] = React.useState<RecurringTemplate | null>(null);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [chooserId, setChooserId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"create" | "dismiss" | null>(null);
  const [chooserError, setChooserError] = React.useState<string | null>(null);
  const [outcome, setOutcome] = React.useState<Outcome | null>(null);
  const [rowError, setRowError] = React.useState(false);

  const chooserTemplate = list.templates.find((tpl) => tpl.id === chooserId) ?? null;
  const withMissed = list.templates.filter((tpl) => tpl.missedPeriods.length > 0);
  const activeCount = list.templates.filter((tpl) => tpl.status === "active").length;

  // ?missed=<id>: open once the list has loaded; unknown ids are ignored silently.
  const handledParam = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!missedParam || list.loading || handledParam.current === missedParam) return;
    handledParam.current = missedParam;
    const target = list.templates.find((tpl) => tpl.id === missedParam);
    if (target && target.missedPeriods.length > 0) setChooserId(target.id);
  }, [missedParam, list.loading, list.templates]);

  const openChooser = (tpl: RecurringTemplate) => {
    setChooserError(null);
    setChooserId(tpl.id);
  };

  const messageFor = (e: unknown): string => {
    if (!(e instanceof ApiError)) return t("recurring.errors.generic");
    const allowed = (e.body as { allowed?: number } | undefined)?.allowed;
    return t(errorKeyFor(e.code), { allowed });
  };

  const resolve = async (action: "create" | "dismiss", dates: string[]) => {
    if (!chooserTemplate) return;
    setBusy(action);
    setChooserError(null);
    try {
      const result: MissedResolution =
        action === "create" ? await list.createMissed(chooserTemplate.id, dates) : await list.dismissMissed(chooserTemplate.id, dates);
      setOutcome({ created: result.created, dismissed: result.dismissed.length, alreadyHandled: result.alreadyHandled.length });
      setChooserId(null);
    } catch (e) {
      setChooserError(messageFor(e));
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (tpl: RecurringTemplate, next: "pause" | "resume") => {
    setRowError(false);
    try {
      if (next === "pause") await list.pause(tpl.id);
      else await list.resume(tpl.id);
    } catch {
      setRowError(true);
    }
  };

  const openDrafts = () => {
    if (!outcome) return;
    if (outcome.created.length === 1) router.push(routes.invoiceEdit(outcome.created[0].invoiceId));
    else router.push(routes.invoicesFiltered("draft"));
  };

  const submitEdit = async (values: RecurringSheetValues) => {
    if (!editing) return;
    await list.update(editing.id, values);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await list.remove(deleting.id);
      setDeleting(null);
    } catch {
      setRowError(true);
      setDeleting(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const outcomeParts: string[] = [];
  if (outcome) {
    if (outcome.created.length > 0) outcomeParts.push(t("recurring.missed.created", { count: outcome.created.length }));
    if (outcome.dismissed > 0) outcomeParts.push(t("recurring.missed.dismissed", { count: outcome.dismissed }));
    if (outcome.alreadyHandled > 0) outcomeParts.push(t("recurring.missed.alreadyHandled", { count: outcome.alreadyHandled }));
  }

  return (
    <ScreenLayout
      header={
        <PageHeader
          title={t("recurring.title")}
          subtitle={t("recurring.subtitle")}
          breadcrumb={[{ label: t("nav.invoices"), href: routes.invoices }, { label: t("recurring.title") }]}
          meta={
            activeCount > 0 ? (
              <Text testID="recurring-active-count" className={type.meta}>
                {t("recurring.activeCount", { count: activeCount })}
              </Text>
            ) : undefined
          }
        />
      }
    >
      <VStack space="md">
        {list.error ? (
          <Text accessibilityRole="alert" testID="recurring-load-error" className="text-sm font-semibold text-err">
            {t("recurring.loadError")}
          </Text>
        ) : null}
        {rowError ? (
          <Text accessibilityRole="alert" testID="recurring-row-error" className="text-sm font-semibold text-err">
            {t("recurring.errors.generic")}
          </Text>
        ) : null}

        {outcome && outcomeParts.length > 0 ? (
          <Banner
            tone="ok"
            testID="recurring-result"
            icon={CheckCircle2}
            action={
              outcome.created.length > 0 ? (
                <Button variant="secondary" testID="recurring-open-drafts" onPress={openDrafts}>
                  <ButtonText>{t("recurring.missed.openDrafts")}</ButtonText>
                </Button>
              ) : undefined
            }
          >
            <Text className="text-sm text-ink">{outcomeParts.join(" ")}</Text>
          </Banner>
        ) : null}

        {withMissed.length > 0 ? (
          <Banner
            tone="warn"
            testID="recurring-missed-banner"
            icon={AlertTriangle}
            action={
              <Button variant="secondary" testID="recurring-missed-banner-action" onPress={() => openChooser(withMissed[0])}>
                <ButtonText>{t("recurring.missed.listBannerAction")}</ButtonText>
              </Button>
            }
          >
            <Text className="text-sm text-ink">{t("recurring.missed.listBanner", { count: withMissed.length })}</Text>
          </Banner>
        ) : null}

        <Banner tone="info" testID="recurring-hint" icon={Info}>
          <Text className={type.meta}>{t("recurring.hint")}</Text>
        </Banner>

        <RecurringList
          templates={list.templates}
          loading={list.loading}
          canWrite={canWrite}
          today={today}
          onPause={(tpl) => void toggle(tpl, "pause")}
          onResume={(tpl) => void toggle(tpl, "resume")}
          onEdit={setEditing}
          onDelete={setDeleting}
          onOpenMissed={openChooser}
          onOpenInvoices={() => router.push(routes.invoices)}
        />
      </VStack>

      <MissedChooser
        open={chooserTemplate !== null}
        template={chooserTemplate}
        canWrite={canWrite}
        busy={busy}
        error={chooserError}
        onCreate={(dates) => void resolve("create", dates)}
        onDismiss={(dates) => void resolve("dismiss", dates)}
        onClose={() => setChooserId(null)}
      />
      <RecurringSheet open={editing !== null} template={editing} today={today} onClose={() => setEditing(null)} onSubmit={submitEdit} />
      <ConfirmDialog
        open={deleting !== null}
        destructive
        busy={deleteBusy}
        title={t("recurring.deleteTitle")}
        message={t("recurring.deleteConfirm")}
        confirmLabel={t("recurring.deleteAction")}
        cancelLabel={t("recurring.sheet.cancel")}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
        testID="recurring-delete-dialog"
      />
    </ScreenLayout>
  );
}
