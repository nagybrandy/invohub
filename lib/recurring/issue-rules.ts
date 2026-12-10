// lib/recurring/issue-rules.ts
// Pure rules applied when a recurring-origin draft is issued
// (docs/plans/2026-12-06-recurring-invoices.md §4, owner tax/legal sign-off
// pending):
//  (a) the teljesítés date must have been entered by the user - the system
//      never derives it, and the issue-date fallback is off for these drafts;
//  (b) a stale issue date (before today, Budapest) becomes today and the due
//      date moves by the same number of days. A future issue date typed by the
//      user is left to the existing issue-date validation.
import { addDaysIso } from "@/lib/dates/iso-day";
import { FulfillmentDateRequiredError } from "@/lib/invoices/errors";
import type { Invoice } from "@/lib/invoices/types";

function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = toIso.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export function applyRecurringIssueRules(data: Invoice, today: string): Invoice {
  if (!data.fulfillmentDate?.trim()) throw new FulfillmentDateRequiredError();
  const issue = data.issueDate.slice(0, 10);
  if (issue >= today) return data;
  const shift = daysBetween(issue, today);
  return { ...data, issueDate: today, dueDate: addDaysIso(data.dueDate, shift) };
}
