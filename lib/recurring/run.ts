// lib/recurring/run.ts
// The recurring-invoice cron logic (docs/plans/2026-12-06-recurring-invoices.md §3).
// Per due template, inside one transaction: claim the period in the run table
// (unique key = idempotency), build the DRAFT, advance the template. Persistence
// sits behind RecurringStore (lib/recurring/store.ts) so the logic is testable
// without Postgres. Never issues an invoice and never talks to NAV.
import { todayBudapestIso } from "@/lib/dates/iso-day";
import { createNotificationOnce } from "@/lib/notifications/service";
import { encodeNotificationText } from "@/lib/notifications/i18n";
import { reportError } from "@/lib/monitoring/report-error";
import { buildDraftInvoice, type DraftClient, type DraftTemplate } from "@/lib/recurring/build-draft";
import { dueOccurrences, nextRunAfter, type Frequency } from "@/lib/recurring/schedule";

/** The template columns the run needs. */
export type DueTemplate = DraftTemplate & {
  id: string;
  userId: string;
  companyId: string | null;
  clientId: string | null;
  frequency: string;
  startDate: string;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrencesCreated: number;
  nextRunDate: string | null;
};

export interface RecurringTx {
  /** SELECT ... FOR UPDATE on the template; null when it no longer exists. */
  lockTemplate(
    templateId: string
  ): Promise<{ status: string; nextRunDate: string | null; occurrencesCreated: number; maxOccurrences: number | null } | null>;
  loadClient(userId: string, clientId: string): Promise<DraftClient | null>;
  pauseTemplate(templateId: string, reason: "partner_missing", now: Date): Promise<void>;
  /** Records earlier due periods as `missed` runs; returns the dates actually inserted (existing rows are left alone). */
  recordMissed(templateId: string, userId: string, periodDates: string[]): Promise<string[]>;
  /** Run id, or null when the (template, period) key already exists. */
  claimRun(templateId: string, userId: string, periodDate: string): Promise<string | null>;
  insertDraft(userId: string, draft: ReturnType<typeof buildDraftInvoice>, now: Date): Promise<void>;
  linkRunInvoice(runId: string, invoiceId: string): Promise<void>;
  /** Guarded by `next_run_date = expectedNextRunDate`; false when the template changed under us. */
  advanceTemplate(
    templateId: string,
    expectedNextRunDate: string,
    patch: { nextRunDate: string | null; status: "active" | "finished"; created: boolean },
    now: Date
  ): Promise<boolean>;
}

export interface RecurringStore {
  selectDue(today: string, limit: number): Promise<DueTemplate[]>;
  transaction<T>(fn: (tx: RecurringTx) => Promise<T>): Promise<T>;
}

export type RunResult = {
  processed: number;
  created: number;
  skipped: number;
  /** Period rows recorded as `missed` in this run. */
  missed: number;
  failed: number;
  truncated: boolean;
  /** Template ids only - fed to alertCronFailures, never returned by the route. */
  failures: { id: string; error: unknown }[];
};

export type RunOptions = {
  store: RecurringStore;
  limit?: number;
  /** Stop starting new templates after this many ms (runInTransaction opens a Pool per call). */
  budgetMs?: number;
  nowMs?: () => number;
};

export const DEFAULT_LIMIT = 50;
export const DEFAULT_BUDGET_MS = 40_000;

class StaleTemplateError extends Error {}

type Outcome =
  | { kind: "created"; draftId: string; period: string; missedPeriods: string[] }
  | { kind: "skipped" }
  | { kind: "partner_missing" };

async function processTemplate(store: RecurringStore, tpl: DueTemplate, today: string, now: Date): Promise<Outcome> {
  return store.transaction(async (tx) => {
    const expected = tpl.nextRunDate as string;
    // Re-check under the row lock: the template may have been paused, edited or
    // deleted (or already advanced by another run) since selectDue read it.
    const locked = await tx.lockTemplate(tpl.id);
    if (!locked || locked.status !== "active" || locked.nextRunDate !== expected) return { kind: "skipped" };
    // The count rule must come from the locked row: a missed-period create may
    // have committed after selectDue read this template.
    const live = { ...tpl, occurrencesCreated: locked.occurrencesCreated, maxOccurrences: locked.maxOccurrences };
    const due = dueOccurrences(
      { ...live, frequency: tpl.frequency as Frequency, nextRunDate: expected },
      today
    );
    if (due.length === 0) {
      // The end rule leaves nothing to run: close the template.
      const ok = await tx.advanceTemplate(tpl.id, expected, { nextRunDate: null, status: "finished", created: false }, now);
      if (!ok) throw new StaleTemplateError();
      return { kind: "skipped" };
    }
    const period = due[due.length - 1];
    const earlier = due.slice(0, -1);

    const client = tpl.clientId ? await tx.loadClient(tpl.userId, tpl.clientId) : null;
    if (!client) {
      await tx.pauseTemplate(tpl.id, "partner_missing", now);
      return { kind: "partner_missing" };
    }

    const missedPeriods = earlier.length > 0 ? await tx.recordMissed(tpl.id, tpl.userId, earlier) : [];

    const runId = await tx.claimRun(tpl.id, tpl.userId, period);
    if (!runId) {
      // Another run already handled this period: just move the schedule on.
      const next = nextRunAfter(
        { ...live, frequency: tpl.frequency as Frequency },
        period,
        today
      );
      await tx.advanceTemplate(
        tpl.id,
        expected,
        { nextRunDate: next, status: next ? "active" : "finished", created: false },
        now
      );
      // Missed rows stay recorded; the user decides about them.
      return { kind: "skipped" };
    }

    const draft = buildDraftInvoice(tpl, client, today, now);
    await tx.insertDraft(tpl.userId, draft, now);
    await tx.linkRunInvoice(runId, draft.id);

    const next = nextRunAfter(
      { ...live, frequency: tpl.frequency as Frequency, occurrencesCreated: live.occurrencesCreated + 1 },
      period,
      today
    );
    const advanced = await tx.advanceTemplate(
      tpl.id,
      expected,
      { nextRunDate: next, status: next ? "active" : "finished", created: true },
      now
    );
    if (!advanced) throw new StaleTemplateError(); // rolls the draft back
    return { kind: "created", draftId: draft.id, period, missedPeriods };
  });
}

async function notify(tpl: DueTemplate, outcome: Outcome): Promise<void> {
  try {
    if (outcome.kind === "created") {
      await createNotificationOnce(tpl.userId, {
        type: "recurring_draft",
        referenceKey: `recurring:${tpl.id}:${outcome.period}`,
        title: encodeNotificationText("notifications.content.recurringDraftTitle"),
        body: encodeNotificationText("notifications.content.recurringDraftBody", { clientName: tpl.clientName }),
        href: `/invoices/${outcome.draftId}/edit`,
      });
      if (outcome.missedPeriods.length > 0) {
        // One notification per detection, not one per period. Only the id goes in the query string.
        const latest = outcome.missedPeriods[outcome.missedPeriods.length - 1];
        await createNotificationOnce(tpl.userId, {
          type: "recurring_draft",
          referenceKey: `recurring-missed:${tpl.id}:${latest}`,
          title: encodeNotificationText("notifications.content.recurringMissedTitle"),
          body: encodeNotificationText("notifications.content.recurringMissedBody", {
            clientName: tpl.clientName,
            count: outcome.missedPeriods.length,
          }),
          href: `/invoices/recurring?missed=${encodeURIComponent(tpl.id)}`,
        });
      }
    } else if (outcome.kind === "partner_missing") {
      await createNotificationOnce(tpl.userId, {
        type: "system",
        referenceKey: `recurring-partner-missing:${tpl.id}`,
        title: encodeNotificationText("notifications.content.recurringPartnerMissingTitle"),
        body: encodeNotificationText("notifications.content.recurringPartnerMissingBody", { clientName: tpl.clientName }),
        href: "/invoices/recurring",
      });
    }
  } catch (error) {
    // A notification failure is reported but never undoes the draft.
    reportError(error, { source: "cron:recurring-invoices", templateId: tpl.id, step: "notify" });
  }
}

export async function runRecurringInvoices(now: Date, options: RunOptions): Promise<RunResult> {
  const { store, limit = DEFAULT_LIMIT, budgetMs = DEFAULT_BUDGET_MS, nowMs = Date.now } = options;
  const today = todayBudapestIso(now);
  const startedAt = nowMs();
  const result: RunResult = { processed: 0, created: 0, skipped: 0, missed: 0, failed: 0, truncated: false, failures: [] };

  const due = await store.selectDue(today, limit);
  if (due.length >= limit) result.truncated = true;

  for (const tpl of due) {
    if (nowMs() - startedAt > budgetMs) {
      result.truncated = true;
      break;
    }
    result.processed += 1;
    try {
      const outcome = await processTemplate(store, tpl, today, now);
      if (outcome.kind === "created") {
        result.created += 1;
        result.missed += outcome.missedPeriods.length;
      }
      else result.skipped += 1;
      await notify(tpl, outcome);
    } catch (error) {
      if (error instanceof StaleTemplateError) {
        result.skipped += 1;
        continue;
      }
      result.failed += 1;
      result.failures.push({ id: tpl.id, error });
    }
  }
  return result;
}
