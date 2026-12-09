// components/recurring/MissedChooser.tsx
// "Kimaradt alkalmak": the user chooses which missed periods get a draft and
// which are dismissed (docs/plans/2026-12-06-recurring-invoices.md §6.1).
// Nothing is pre-selected. A dialog (560 px) on desktop, a bottom sheet with
// stacked full-width buttons on phones (the Sheet decides). Errors from the API
// stay here as an inline role="alert"; the selection is kept.
import * as React from "react";
import { Check } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { RecurringSummaryCard } from "@/components/recurring/RecurringSummaryCard";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { Pressable } from "@/components/ui/pressable";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { formatDateOnly } from "@/lib/dates/format";
import type { RecurringTemplate } from "@/lib/recurring/client-types";
import { missedLimit } from "@/lib/recurring/format";
import { type } from "@/lib/ui/type";

export type MissedChooserProps = {
  open: boolean;
  template: RecurringTemplate | null;
  /** Viewers see the list but no action buttons (the API would refuse the POST). */
  canWrite: boolean;
  /** Which action is in flight; its button shows a spinner and both are disabled. */
  busy: "create" | "dismiss" | null;
  /** Already translated message for an error of the last call (partner missing, network, ...). */
  error: string | null;
  onCreate: (periodDates: string[]) => void;
  onDismiss: (periodDates: string[]) => void;
  onClose: () => void;
};

export function MissedChooser({ open, template, canWrite, busy, error, onCreate, onDismiss, onClose }: MissedChooserProps) {
  const { t } = useTranslation();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());

  // Nothing is pre-selected - each time the chooser opens for a template it starts empty.
  const templateId = template?.id;
  React.useEffect(() => {
    setSelected(new Set());
  }, [templateId, open]);

  // Keep only dates that are still missed (the list refreshes after a call).
  const dates = template?.missedPeriods ?? [];
  const chosen = dates.filter((d) => selected.has(d));
  const limit = template ? missedLimit(template) : null;
  const limitReached = limit !== null && limit.remaining === 0;
  const overLimit = limit !== null && chosen.length > limit.remaining;
  const loading = busy !== null;

  const toggle = (date: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });

  const allSelected = dates.length > 0 && chosen.length === dates.length;

  const footer = canWrite ? (
    <Box className="flex-row flex-wrap items-center justify-end gap-3 phone:flex-col phone:items-stretch" testID="missed-actions">
      {limitReached ? (
        <Button
          variant="secondary"
          size="form"
          testID="missed-dismiss-all"
          isDisabled={loading || dates.length === 0}
          onPress={() => onDismiss(dates)}
          className="phone:w-full"
        >
          {busy === "dismiss" ? <ButtonSpinner /> : null}
          <ButtonText>{t("recurring.missed.dismissAll", { count: dates.length })}</ButtonText>
        </Button>
      ) : (
        <>
          <Button
            size="form"
            testID="missed-create"
            isDisabled={loading || chosen.length === 0 || overLimit}
            onPress={() => onCreate(chosen)}
            className="phone:order-1 phone:w-full"
          >
            {busy === "create" ? <ButtonSpinner /> : null}
            <ButtonText>{t("recurring.missed.create", { count: chosen.length })}</ButtonText>
          </Button>
          <Button
            variant="secondary"
            size="form"
            testID="missed-dismiss"
            isDisabled={loading || chosen.length === 0}
            onPress={() => onDismiss(chosen)}
            className="phone:order-2 phone:w-full"
          >
            {busy === "dismiss" ? <ButtonSpinner /> : null}
            <ButtonText>{t("recurring.missed.dismiss", { count: chosen.length })}</ButtonText>
          </Button>
        </>
      )}
      <Button variant="tertiary" size="form" testID="missed-close" onPress={onClose} className="phone:order-3 phone:w-full">
        <ButtonText>{t("recurring.missed.close")}</ButtonText>
      </Button>
    </Box>
  ) : (
    <Box className="flex-row justify-end">
      <Button variant="tertiary" size="form" testID="missed-close" onPress={onClose}>
        <ButtonText>{t("recurring.missed.close")}</ButtonText>
      </Button>
    </Box>
  );

  return (
    <Sheet
      open={open && template !== null}
      onClose={onClose}
      title={t("recurring.missed.title")}
      presentation="auto"
      maxWidth={560}
      footer={footer}
      testID="missed-chooser"
    >
      {template ? (
        <Box className="gap-4">
          <RecurringSummaryCard template={template} />
          <Text className="text-sm text-ink">{t("recurring.missed.intro")}</Text>

          <Box className="gap-2">
            <Box className="flex-row flex-wrap items-center justify-between gap-2">
              <Text className="text-[13px] font-semibold text-ink">
                {t("recurring.missed.listLabel", { count: dates.length })}
              </Text>
              {canWrite && !limitReached ? (
                <Pressable
                  testID="missed-toggle-all"
                  accessibilityRole="button"
                  onPress={() => setSelected(allSelected ? new Set() : new Set(dates))}
                  className="min-h-11 justify-center"
                >
                  <Text className="text-[13px] font-semibold text-primary">
                    {allSelected ? t("recurring.missed.clearSelection") : t("recurring.missed.selectAll")}
                  </Text>
                </Pressable>
              ) : null}
            </Box>
            <Box accessibilityRole="list" className="overflow-hidden rounded-card border border-line">
              {dates.map((date) => {
                const checked = selected.has(date);
                const disabled = !canWrite || limitReached || loading;
                return (
                  <Pressable
                    key={date}
                    testID={`missed-row-${date}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked, disabled }}
                    accessibilityLabel={formatDateOnly(date)}
                    disabled={disabled}
                    onPress={() => toggle(date)}
                    className="min-h-14 flex-row items-center gap-3 border-b border-line px-3 last:border-b-0"
                  >
                    <Box
                      className={`h-5 w-5 items-center justify-center rounded border ${
                        checked ? "border-primary bg-primary" : "border-line-strong bg-surface"
                      }`}
                    >
                      {checked ? <Check size={14} color="white" /> : null}
                    </Box>
                    <Text className="text-sm font-semibold text-ink">{formatDateOnly(date)}</Text>
                  </Pressable>
                );
              })}
            </Box>
          </Box>

          {limit && !limitReached ? (
            <Text className={type.meta} testID="missed-remaining">
              {t("recurring.missed.remaining", { remaining: limit.remaining, created: limit.created, max: limit.max })}
            </Text>
          ) : null}
          {limitReached ? (
            <Text className="text-sm text-warn" testID="missed-limit-reached">
              {t("recurring.missed.limitReached")}
            </Text>
          ) : null}
          {overLimit && limit ? (
            <Text accessibilityRole="alert" className="text-sm font-semibold text-err" testID="missed-over-limit">
              {t("recurring.errors.missedExceedsRemaining", { allowed: limit.remaining })}
            </Text>
          ) : null}

          {canWrite ? (
            <Box className="gap-2">
              {!limitReached ? (
                <Box className="rounded-control bg-warn-wash px-3 py-2">
                  <Text className="text-[13px] text-warn" testID="missed-draft-note">
                    {t("recurring.missed.draftNote")}
                  </Text>
                </Box>
              ) : null}
              <Text className={type.meta} testID="missed-dismiss-note">
                {t("recurring.missed.dismissNote")}
              </Text>
            </Box>
          ) : null}

          {error ? (
            <Text accessibilityRole="alert" className="text-sm font-semibold text-err" testID="missed-error">
              {error}
            </Text>
          ) : null}
        </Box>
      ) : null}
    </Sheet>
  );
}
