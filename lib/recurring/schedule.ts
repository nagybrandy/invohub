// lib/recurring/schedule.ts
// Pure schedule maths for recurring invoices (docs/plans/2026-12-06-recurring-invoices.md §2).
// Dates are YYYY-MM-DD strings, arithmetic on Date.UTC only: no DST or server
// timezone drift, no Date.now(). "Today" is always passed in (Budapest day).

export type Frequency = "monthly" | "quarterly" | "yearly";
export const FREQUENCIES: readonly Frequency[] = ["monthly", "quarterly", "yearly"];

const STEP: Record<Frequency, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/** The fields of a template the schedule maths needs. */
export type ScheduleRule = {
  frequency: Frequency;
  startDate: string;
  endDate: string | null;
  maxOccurrences: number | null;
};

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** n-th occurrence (n = 0, 1, 2 ...). Anchored on the start day, clamped to the month length. */
export function occurrenceDate(startDate: string, frequency: Frequency, n: number): string {
  const [y, m, d] = parts(startDate);
  const total = y * 12 + (m - 1) + n * STEP[frequency];
  const year = Math.floor(total / 12);
  const month1 = (total % 12) + 1;
  return `${String(year).padStart(4, "0")}-${pad(month1)}-${pad(Math.min(d, daysInMonth(year, month1)))}`;
}

/** First occurrence on or after `day`. */
export function nextOccurrenceOnOrAfter(
  startDate: string,
  frequency: Frequency,
  day: string
): { n: number; date: string } {
  const [sy, sm] = parts(startDate);
  const [dy, dm] = parts(day);
  const monthsApart = (dy * 12 + dm) - (sy * 12 + sm);
  let n = Math.max(0, Math.floor(monthsApart / STEP[frequency]) - 1);
  while (occurrenceDate(startDate, frequency, n) < day) n += 1;
  return { n, date: occurrenceDate(startDate, frequency, n) };
}

/** Calendar bucket (month index divided by the step): one draft per calendar period. */
function bucket(iso: string, frequency: Frequency): number {
  const [y, m] = parts(iso);
  return Math.floor((y * 12 + (m - 1)) / STEP[frequency]);
}

type CountState = { occurrencesCreated: number };

function withinEndRules(rule: ScheduleRule, state: CountState, date: string): boolean {
  if (rule.endDate && date > rule.endDate) return false;
  if (rule.maxOccurrences != null && state.occurrencesCreated >= rule.maxOccurrences) return false;
  return true;
}

/**
 * Next run date for create / edit / resume: the first occurrence that is
 * later than the latest handled period AND in a later calendar period than it
 * AND on or after `today`, subject to the end rule. Null = finished.
 * The calendar-period check means that editing the start date after a draft
 * was created for e.g. 01-01 cannot produce a second draft in January.
 */
export function nextRunAfter(
  rule: ScheduleRule & CountState,
  latestPeriodDate: string | null,
  today: string
): string | null {
  let n = nextOccurrenceOnOrAfter(rule.startDate, rule.frequency, today).n;
  for (let guard = 0; guard < 10000; guard += 1, n += 1) {
    const date = occurrenceDate(rule.startDate, rule.frequency, n);
    if (!withinEndRules(rule, rule, date)) return null;
    if (latestPeriodDate) {
      if (date <= latestPeriodDate) continue;
      if (bucket(date, rule.frequency) <= bucket(latestPeriodDate, rule.frequency)) continue;
    }
    return date;
  }
  return null;
}

/**
 * Occurrence dates that are due: from the template's `nextRunDate` up to and
 * including `today`, capped by the end rule. The last one is the period to
 * create; the earlier ones are recorded as skipped (catch-up rule).
 */
export function dueOccurrences(
  template: ScheduleRule & CountState & { nextRunDate: string },
  today: string
): string[] {
  const out: string[] = [];
  let n = nextOccurrenceOnOrAfter(template.startDate, template.frequency, template.nextRunDate).n;
  for (let guard = 0; guard < 10000; guard += 1, n += 1) {
    const date = occurrenceDate(template.startDate, template.frequency, n);
    if (date > today) break;
    if (!withinEndRules(template, template, date)) break;
    out.push(date);
  }
  return out;
}

/** The next `count` run dates a new schedule would produce (for the sheet preview). */
export function previewRuns(rule: ScheduleRule, today: string, count = 3): string[] {
  const out: string[] = [];
  let n = nextOccurrenceOnOrAfter(rule.startDate, rule.frequency, today).n;
  while (out.length < count) {
    if (rule.maxOccurrences != null && out.length >= rule.maxOccurrences) break;
    const date = occurrenceDate(rule.startDate, rule.frequency, n);
    if (rule.endDate && date > rule.endDate) break;
    out.push(date);
    n += 1;
  }
  return out;
}

/**
 * Default start for a template made from an invoice: the source issue date
 * plus one interval (so it does not re-create the invoice it came from),
 * clamped to the first occurrence on or after today.
 */
export function defaultStartDate(sourceIssueDate: string, frequency: Frequency, today: string): string {
  const afterOneInterval = occurrenceDate(sourceIssueDate, frequency, 1);
  const floor = afterOneInterval > today ? afterOneInterval : today;
  return nextOccurrenceOnOrAfter(sourceIssueDate, frequency, floor).date;
}
