// lib/recurring/format.ts
// Pure presentation helpers for the recurring-invoice screens (no React, no I/O).
import type { RecurringTemplate } from "@/lib/recurring/client-types";
import { formatDateOnly } from "@/lib/dates/format";

type T = (key: string, params?: Record<string, unknown>) => string;

export function daysUntil(isoDate: string, today: string): number {
  const [y1, m1, d1] = today.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = isoDate.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function nextRunLabel(nextRunDate: string, today: string, t: T): string {
  const days = daysUntil(nextRunDate, today);
  if (days <= 0) return t("recurring.today");
  if (days === 1) return t("recurring.tomorrow");
  return t("recurring.inDays", { count: days });
}

/** "minden hónap 31. napján · nincs vége" (day anchored on the start date). */
export function cadenceLabel(tpl: Pick<RecurringTemplate, "frequency" | "startDate" | "endDate" | "maxOccurrences">, t: T, locale: string): string {
  const [y, m, d] = tpl.startDate.split("-").map(Number);
  const cadence =
    tpl.frequency === "yearly"
      ? t("recurring.cadence.yearly", {
          date: new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale === "hu" ? "hu-HU" : "en-US", {
            month: "long",
            day: "numeric",
            timeZone: "UTC",
          }),
        })
      : t(`recurring.cadence.${tpl.frequency}`, { day: d });
  const end = tpl.endDate
    ? t("recurring.endLine.date", { date: formatDateOnly(tpl.endDate) })
    : tpl.maxOccurrences != null
      ? t("recurring.endLine.count", { count: tpl.maxOccurrences })
      : t("recurring.endLine.none");
  return `${cadence} · ${end}`;
}

/** The sheet's month-end hint: shown when the start day is the 29th-31st. */
export function monthEndHintApplies(startDate: string): boolean {
  const day = Number(startDate.slice(8, 10));
  return Number.isInteger(day) && day >= 29;
}

const ERROR_KEYS: Record<string, string> = {
  startInPast: "recurring.errors.startInPast",
  endBeforeStart: "recurring.errors.endBeforeStart",
  endAndCount: "recurring.errors.endAndCount",
  invalidMaxOccurrences: "recurring.errors.invalidMaxOccurrences",
  invalidStartDate: "recurring.errors.invalidStartDate",
  invalidEndDate: "recurring.errors.invalidEndDate",
  sourceNotAllowed: "recurring.errors.sourceNotAllowed",
  partnerRequired: "recurring.errors.partnerRequired",
  missed_exceeds_remaining: "recurring.errors.missedExceedsRemaining",
  not_missed: "recurring.errors.notMissed",
  partner_missing: "recurring.errors.partnerMissing",
};

export function errorKeyFor(code: string | undefined): string {
  return (code && ERROR_KEYS[code]) || "recurring.errors.generic";
}

/** Remaining drafts under a count rule, or null when the schedule has no count rule. */
export function missedLimit(
  tpl: Pick<RecurringTemplate, "maxOccurrences" | "occurrencesCreated">
): { remaining: number; created: number; max: number } | null {
  if (tpl.maxOccurrences == null) return null;
  return {
    remaining: Math.max(0, tpl.maxOccurrences - tpl.occurrencesCreated),
    created: tpl.occurrencesCreated,
    max: tpl.maxOccurrences,
  };
}
