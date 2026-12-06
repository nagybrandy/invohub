// components/recurring/RecurringSheet.tsx
// Create / edit sheet of a recurring schedule (RecurringSheet artboard): frequency,
// first run, end (none / date / count), a live preview of the next 3 runs from the
// same pure previewRuns the server uses, the month-end hint for start days 29-31 and
// the fixed note that a DRAFT - not an invoice - is created.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/components/layout/FormField";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Input, InputField } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { ApiError } from "@/lib/api/client";
import { formatDateOnly } from "@/lib/dates/format";
import { todayBudapestIso } from "@/lib/dates/iso-day";
import type { RecurringTemplate } from "@/lib/recurring/client-types";
import { errorKeyFor, monthEndHintApplies } from "@/lib/recurring/format";
import { defaultStartDate, previewRuns, type Frequency } from "@/lib/recurring/schedule";
import { validateSchedule } from "@/lib/recurring/validate";
import { type } from "@/lib/ui/type";

export type RecurringSheetValues = {
  frequency: Frequency;
  startDate: string;
  endDate: string | null;
  maxOccurrences: number | null;
};

export type RecurringSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Create mode: the invoice or draft the schedule is made from. */
  source?: { id: string; clientName: string; issueDate: string } | null;
  /** Edit mode: the template being edited. */
  template?: RecurringTemplate | null;
  /** Budapest day, injectable for tests. */
  today?: string;
  /** Rejects with the ApiError of a failed call; the sheet shows it inline. */
  onSubmit: (values: RecurringSheetValues) => Promise<void>;
};

type EndMode = "none" | "date" | "count";

export function RecurringSheet({ open, onClose, source, template, today: todayProp, onSubmit }: RecurringSheetProps) {
  const { t } = useTranslation();
  const today = todayProp ?? todayBudapestIso();
  const editing = Boolean(template);

  const initial = React.useMemo(() => {
    const frequency: Frequency = template?.frequency ?? "monthly";
    return {
      frequency,
      startDate: template?.startDate ?? defaultStartDate(source?.issueDate ?? today, frequency, today),
      endMode: (template?.endDate ? "date" : template?.maxOccurrences != null ? "count" : "none") as EndMode,
      endDate: template?.endDate ?? "",
      count: template?.maxOccurrences != null ? String(template.maxOccurrences) : "",
    };
  }, [template, source, today]);

  const [frequency, setFrequency] = React.useState<Frequency>(initial.frequency);
  const [startDate, setStartDate] = React.useState(initial.startDate);
  const [startTouched, setStartTouched] = React.useState(editing);
  const [endMode, setEndMode] = React.useState<EndMode>(initial.endMode);
  const [endDate, setEndDate] = React.useState(initial.endDate);
  const [count, setCount] = React.useState(initial.count);
  const [errorKey, setErrorKey] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  // Reset whenever the sheet is (re)opened for another source / template.
  React.useEffect(() => {
    if (!open) return;
    setFrequency(initial.frequency);
    setStartDate(initial.startDate);
    setStartTouched(editing);
    setEndMode(initial.endMode);
    setEndDate(initial.endDate);
    setCount(initial.count);
    setErrorKey(null);
    setSaving(false);
  }, [open, initial, editing]);

  function changeFrequency(next: Frequency) {
    setFrequency(next);
    // An untouched default start follows the frequency (source date + one interval).
    if (!editing && !startTouched) setStartDate(defaultStartDate(source?.issueDate ?? today, next, today));
  }

  const maxOccurrences = endMode === "count" && count.trim() !== "" ? Number(count) : null;
  const rule = {
    frequency,
    startDate,
    endDate: endMode === "date" && endDate ? endDate : null,
    maxOccurrences: endMode === "count" ? maxOccurrences : null,
  };

  const validation = validateSchedule({ ...rule, maxOccurrences: endMode === "count" && count.trim() === "" ? 0 : rule.maxOccurrences });
  const startChanged = !editing || startDate !== template?.startDate;
  const localErrorKey =
    startDate && startChanged && validation === null && startDate < today
      ? "recurring.errors.startInPast"
      : validation
        ? errorKeyFor(validation)
        : null;

  const preview = localErrorKey ? [] : previewRuns(rule, today, 3);

  async function submit() {
    if (localErrorKey) return; // already visible inline

    setSaving(true);
    setErrorKey(null);
    try {
      await onSubmit({ frequency, startDate, endDate: rule.endDate, maxOccurrences: rule.maxOccurrences });
    } catch (e) {
      setErrorKey(errorKeyFor(e instanceof ApiError ? e.code : undefined));
    } finally {
      setSaving(false);
    }
  }

  const title = editing ? t("recurring.sheet.editTitle") : t("recurring.sheet.createTitle");
  // Start-date problems sit under the start field, everything else in the alert.
  const startError =
    localErrorKey === "recurring.errors.startInPast" || localErrorKey === "recurring.errors.invalidStartDate"
      ? localErrorKey
      : null;
  const shownError = errorKey ?? (localErrorKey && !startError ? localErrorKey : null);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      presentation="auto"
      testID="recurring-sheet"
      footer={
        <Box className="flex-row flex-wrap items-center justify-end gap-3 phone:flex-col-reverse phone:items-stretch">
          <Button variant="secondary" size="form" testID="recurring-sheet-cancel" onPress={onClose} className="phone:w-full">
            <ButtonText>{t("recurring.sheet.cancel")}</ButtonText>
          </Button>
          <Button size="form" testID="recurring-sheet-save" isDisabled={saving} onPress={() => void submit()} className="phone:w-full">
            {saving ? <ButtonSpinner /> : null}
            <ButtonText>{saving ? t("recurring.sheet.saving") : t("recurring.sheet.save")}</ButtonText>
          </Button>
        </Box>
      }
    >
      <Box className="gap-4">
        {source ? (
          <Box className="gap-0.5" testID="recurring-sheet-source">
            <Text className={type.meta}>{t("recurring.sheet.source")}</Text>
            <Text className="text-sm font-semibold text-ink">{source.clientName}</Text>
          </Box>
        ) : template ? (
          <Box className="gap-0.5" testID="recurring-sheet-source">
            <Text className={type.meta}>{t("recurring.sheet.source")}</Text>
            <Text className="text-sm font-semibold text-ink">{template.clientName}</Text>
          </Box>
        ) : null}

        <FormField label={t("recurring.frequency.label")}>
          <SegmentedControl
            fullWidth
            outlined
            value={frequency}
            onChange={(v) => changeFrequency(v as Frequency)}
            accessibilityLabel={t("recurring.frequency.label")}
            options={(["monthly", "quarterly", "yearly"] as const).map((f) => ({
              value: f,
              label: t(`recurring.frequency.${f}`),
              testID: `recurring-frequency-${f}`,
            }))}
            testID="recurring-frequency"
          />
        </FormField>

        <FormField label={t("recurring.startDate")} error={startError ? t(startError) : undefined}>
          <DateField
            value={startDate}
            onChange={(v) => {
              setStartDate(v);
              setStartTouched(true);
            }}
            testID="recurring-start-date"
            accessibilityLabel={t("recurring.startDate")}
          />
        </FormField>

        <FormField label={t("recurring.end.label")}>
          <SegmentedControl
            fullWidth
            outlined
            value={endMode}
            onChange={(v) => setEndMode(v as EndMode)}
            accessibilityLabel={t("recurring.end.label")}
            options={(["none", "date", "count"] as const).map((m) => ({
              value: m,
              label: t(`recurring.end.${m}`),
              testID: `recurring-end-${m}`,
            }))}
            testID="recurring-end"
          />
        </FormField>

        {endMode === "date" ? (
          <FormField label={t("recurring.end.dateLabel")}>
            <DateField value={endDate} onChange={setEndDate} testID="recurring-end-date" accessibilityLabel={t("recurring.end.dateLabel")} />
          </FormField>
        ) : null}
        {endMode === "count" ? (
          <FormField label={t("recurring.end.countLabel")}>
            <Input>
              <InputField
                testID="recurring-end-count"
                keyboardType="number-pad"
                value={count}
                onChangeText={(v: string) => setCount(v.replace(/[^0-9]/g, ""))}
                accessibilityLabel={t("recurring.end.countLabel")}
              />
            </Input>
          </FormField>
        ) : null}

        <Box className="gap-1 rounded-card border border-line bg-wash2 p-3" testID="recurring-preview">
          <Text className="text-[13px] font-semibold text-ink">{t("recurring.preview")}</Text>
          {preview.length > 0 ? (
            preview.map((date) => (
              <Text key={date} className="text-sm text-ink" testID={`recurring-preview-${date}`}>
                {formatDateOnly(date)}
              </Text>
            ))
          ) : (
            <Text className={type.meta}>{t("recurring.previewEmpty")}</Text>
          )}
          {monthEndHintApplies(startDate) ? (
            <Text className={type.meta} testID="recurring-month-end-hint">
              {t("recurring.monthEndHint")}
            </Text>
          ) : null}
        </Box>

        <Text className={type.meta} testID="recurring-draft-note">
          {t("recurring.draftNote")}
        </Text>

        {shownError ? (
          <Text accessibilityRole="alert" className="text-sm font-semibold text-err" testID="recurring-sheet-error">
            {t(shownError, { allowed: 0 })}
          </Text>
        ) : null}
      </Box>
    </Sheet>
  );
}
