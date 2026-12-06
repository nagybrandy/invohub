// lib/recurring/missed.ts
// Missed periods: the user decides (docs/plans/2026-12-06-recurring-invoices.md §3.2).
// One transaction under the template's row lock (the same lock the cron and
// updateTemplate take). A period can never get a second draft: the unique
// (template_id, period_date) key plus the guarded `status = 'missed'` claim.
// Persistence sits behind MissedStore (lib/recurring/store.ts), so the logic is
// tested without Postgres. Creates DRAFTS only; never issues, never talks to NAV.
import { todayBudapestIso } from "@/lib/dates/iso-day";
import { buildDraftInvoice, type DraftClient, type DraftTemplate } from "@/lib/recurring/build-draft";
import type { RecurringTemplateDto } from "@/lib/recurring/dto";

export type MissedTemplate = DraftTemplate & {
  id: string;
  userId: string;
  clientId: string | null;
  maxOccurrences: number | null;
  occurrencesCreated: number;
  status: string;
  nextRunDate: string | null;
};

export interface MissedTx {
  /** SELECT ... FOR UPDATE scoped by user_id; null when not this account's. */
  lockTemplate(userId: string, templateId: string): Promise<MissedTemplate | null>;
  loadRuns(templateId: string, periodDates: string[]): Promise<{ periodDate: string; status: string }[]>;
  /** UPDATE ... SET status='skipped' WHERE status='missed' RETURNING period_date. */
  dismissRuns(templateId: string, periodDates: string[]): Promise<string[]>;
  loadClient(userId: string, clientId: string): Promise<DraftClient | null>;
  /** UPDATE ... SET status='created' WHERE status='missed' RETURNING id; null when someone else took it. */
  claimMissedRun(templateId: string, periodDate: string): Promise<string | null>;
  insertDraft(userId: string, draft: ReturnType<typeof buildDraftInvoice>, now: Date): Promise<void>;
  linkRunInvoice(runId: string, invoiceId: string): Promise<void>;
  /** occurrences_created += count; when `finish`, status='finished' and next_run_date=null. */
  addCreated(templateId: string, count: number, finish: boolean, now: Date): Promise<void>;
  loadDto(userId: string, templateId: string): Promise<RecurringTemplateDto>;
}

export interface MissedStore {
  transaction<T>(fn: (tx: MissedTx) => Promise<T>): Promise<T>;
}

export type MissedAction = "create" | "dismiss";

export type MissedResult =
  | {
      ok: true;
      value: {
        created: { periodDate: string; invoiceId: string }[];
        dismissed: string[];
        alreadyHandled: string[];
        template: RecurringTemplateDto;
      };
    }
  | { ok: false; status: 404; code: "notFound" }
  | { ok: false; status: 422; code: "not_missed" | "partner_missing" }
  | { ok: false; status: 422; code: "missed_exceeds_remaining"; allowed: number };

export async function resolveMissedPeriods(
  userId: string,
  templateId: string,
  input: { periodDates: string[]; action: MissedAction },
  now: Date,
  { store }: { store: MissedStore }
): Promise<MissedResult> {
  const today = todayBudapestIso(now);
  const dates = [...new Set(input.periodDates)].sort();

  return store.transaction(async (tx): Promise<MissedResult> => {
    const template = await tx.lockTemplate(userId, templateId);
    if (!template) return { ok: false, status: 404, code: "notFound" };

    const runs = await tx.loadRuns(templateId, dates);
    const statusByDate = new Map(runs.map((r) => [r.periodDate, r.status]));
    // A date with no run row at all: nothing is changed.
    if (dates.some((d) => !statusByDate.has(d))) return { ok: false, status: 422, code: "not_missed" };

    const alreadyHandled = dates.filter((d) => statusByDate.get(d) !== "missed");
    const pending = dates.filter((d) => statusByDate.get(d) === "missed");

    if (input.action === "dismiss") {
      const dismissed = pending.length > 0 ? (await tx.dismissRuns(templateId, pending)).sort() : [];
      const lost = pending.filter((d) => !dismissed.includes(d));
      return {
        ok: true,
        value: {
          created: [],
          dismissed,
          alreadyHandled: [...alreadyHandled, ...lost].sort(),
          template: await tx.loadDto(userId, templateId),
        },
      };
    }

    // action === "create"
    if (template.maxOccurrences != null) {
      const remaining = Math.max(0, template.maxOccurrences - template.occurrencesCreated);
      if (pending.length > remaining) {
        return { ok: false, status: 422, code: "missed_exceeds_remaining", allowed: remaining };
      }
    }

    const created: { periodDate: string; invoiceId: string }[] = [];
    const lost: string[] = [];
    if (pending.length > 0) {
      const client = template.clientId ? await tx.loadClient(userId, template.clientId) : null;
      if (!client) return { ok: false, status: 422, code: "partner_missing" };

      for (const periodDate of pending) {
        const runId = await tx.claimMissedRun(templateId, periodDate);
        if (!runId) {
          lost.push(periodDate);
          continue;
        }
        // An ordinary recurring draft: issue date = today, no teljesítés date.
        const draft = buildDraftInvoice(template, client, today, now);
        await tx.insertDraft(userId, draft, now);
        await tx.linkRunInvoice(runId, draft.id);
        created.push({ periodDate, invoiceId: draft.id });
      }

      if (created.length > 0) {
        const reached =
          template.maxOccurrences != null && template.occurrencesCreated + created.length >= template.maxOccurrences;
        await tx.addCreated(templateId, created.length, reached, now);
      }
    }

    return {
      ok: true,
      value: {
        created,
        dismissed: [],
        alreadyHandled: [...alreadyHandled, ...lost].sort(),
        template: await tx.loadDto(userId, templateId),
      },
    };
  });
}
