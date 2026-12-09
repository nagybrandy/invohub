// lib/recurring/service.ts
// Persistence for recurring-invoice templates. Every query is scoped by
// `userId` (the billing account; requireSession already swaps the session
// user to the selected account), so another account's template is "not found".
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { runInTransaction, type DbTransaction } from "@/db/transaction";
import { recurringInvoiceRun, recurringInvoiceTemplate } from "@/db/schema";
import { getCompanyByUserId } from "@/lib/companies/service";
import { todayBudapestIso } from "@/lib/dates/iso-day";
import { createId } from "@/lib/id";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { getInvoiceById } from "@/lib/invoices/service";
import type { Invoice } from "@/lib/invoices/types";
import { snapshotLines, stripFulfillmentNote } from "@/lib/recurring/build-draft";
import { defaultStartDate, nextRunAfter, type Frequency, type ScheduleRule } from "@/lib/recurring/schedule";
import {
  validateSchedule,
  validateSourceInvoice,
  type CreateInput,
  type RecurringErrorCode,
  type UpdateInput,
} from "@/lib/recurring/validate";

import { toTemplateDto, type RecurringTemplateDto, type RecurringTemplateRow as TemplateRow } from "@/lib/recurring/dto";

export type { RecurringTemplateDto };

export type ServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 404 | 422; code: RecurringErrorCode | "notFound" };

const fail = (status: 404 | 422, code: RecurringErrorCode | "notFound"): ServiceResult<never> => ({ ok: false, status, code });

function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = toIso.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

function snapshotFromInvoice(source: Invoice) {
  const totals = calculateInvoiceTotals(source.lineItems);
  return {
    clientId: source.clientId ?? null,
    clientName: source.clientName,
    sourceInvoiceId: source.id,
    documentType: "invoice",
    currency: source.currency,
    lineItems: snapshotLines(source.lineItems),
    netTotal: totals.subtotal.toFixed(2),
    grossTotal: totals.totalAmount.toFixed(2),
  };
}

/** Period dates of the `missed` runs, grouped by template id (one query, not one per template). */
async function loadMissedPeriods(
  executor: Pick<DbTransaction, "select">,
  userId: string,
  templateIds: string[]
): Promise<Map<string, string[]>> {
  const byTemplate = new Map<string, string[]>();
  if (templateIds.length === 0) return byTemplate;
  const rows = await executor
    .select({ templateId: recurringInvoiceRun.templateId, periodDate: recurringInvoiceRun.periodDate })
    .from(recurringInvoiceRun)
    .where(
      and(
        eq(recurringInvoiceRun.userId, userId),
        eq(recurringInvoiceRun.status, "missed"),
        inArray(recurringInvoiceRun.templateId, templateIds)
      )
    )
    .orderBy(asc(recurringInvoiceRun.periodDate));
  for (const r of rows ?? []) {
    if (!r.templateId) continue;
    const list = byTemplate.get(r.templateId) ?? [];
    list.push(r.periodDate);
    byTemplate.set(r.templateId, list);
  }
  return byTemplate;
}

export async function listTemplates(userId: string): Promise<RecurringTemplateDto[]> {
  const rows = await db
    .select()
    .from(recurringInvoiceTemplate)
    .where(eq(recurringInvoiceTemplate.userId, userId))
    .orderBy(
      sql`case ${recurringInvoiceTemplate.status} when 'active' then 0 when 'paused' then 1 else 2 end`,
      asc(recurringInvoiceTemplate.nextRunDate),
      asc(recurringInvoiceTemplate.id)
    );
  const missed = await loadMissedPeriods(db, userId, rows.map((r) => r.id));
  return rows.map((r) => toTemplateDto(r, missed.get(r.id)));
}

async function loadRow(userId: string, id: string): Promise<TemplateRow | null> {
  const [row] = await db
    .select()
    .from(recurringInvoiceTemplate)
    .where(and(eq(recurringInvoiceTemplate.id, id), eq(recurringInvoiceTemplate.userId, userId)));
  return row ?? null;
}

export async function getTemplate(userId: string, id: string): Promise<RecurringTemplateDto | null> {
  const row = await loadRow(userId, id);
  if (!row) return null;
  const missed = await loadMissedPeriods(db, userId, [row.id]);
  return toTemplateDto(row, missed.get(row.id));
}

/** The latest handled period (created, skipped or missed) of a template, or null. */
async function latestRunPeriod(executor: Pick<DbTransaction, "select">, templateId: string): Promise<string | null> {
  const [row] = await executor
    .select({ latest: sql<string | null>`max(${recurringInvoiceRun.periodDate})` })
    .from(recurringInvoiceRun)
    .where(eq(recurringInvoiceRun.templateId, templateId));
  return row?.latest ?? null;
}

export async function createTemplate(
  userId: string,
  input: CreateInput,
  now: Date = new Date()
): Promise<ServiceResult<RecurringTemplateDto>> {
  const today = todayBudapestIso(now);
  const source = await getInvoiceById(userId, input.sourceInvoiceId);
  if (!source) return fail(404, "notFound");
  const sourceError = validateSourceInvoice(source);
  if (sourceError) return fail(422, sourceError);

  const startDate = input.startDate ?? defaultStartDate(source.issueDate, input.frequency, today);
  const rule: ScheduleRule = {
    frequency: input.frequency,
    startDate,
    endDate: input.endDate,
    maxOccurrences: input.maxOccurrences,
  };
  const scheduleError = validateSchedule(rule);
  if (scheduleError) return fail(422, scheduleError);

  const company = await getCompanyByUserId(userId);
  const sourceTerm = daysBetween(source.issueDate, source.dueDate);
  const paymentTermDays = input.paymentTermDays ?? (sourceTerm >= 0 ? sourceTerm : (company?.defaultPaymentTermDays ?? 8));
  const nextRunDate = nextRunAfter({ ...rule, occurrencesCreated: 0 }, null, today);

  const [row] = await db
    .insert(recurringInvoiceTemplate)
    .values({
      id: createId(),
      userId,
      companyId: company?.id ?? null,
      ...snapshotFromInvoice(source),
      language: source.language ?? null,
      paymentMethod: input.paymentMethod ?? source.paymentMethod ?? null,
      paymentTermDays,
      notes: stripFulfillmentNote(source.notes),
      frequency: input.frequency,
      startDate,
      endDate: input.endDate,
      maxOccurrences: input.maxOccurrences,
      occurrencesCreated: 0,
      nextRunDate,
      status: nextRunDate ? "active" : "finished",
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return { ok: true, value: toTemplateDto(row) };
}

export async function updateTemplate(
  userId: string,
  id: string,
  patch: UpdateInput,
  now: Date = new Date()
): Promise<ServiceResult<RecurringTemplateDto>> {
  const today = todayBudapestIso(now);

  let resnapshot: Partial<ReturnType<typeof snapshotFromInvoice>> & { notes?: string | null; language?: string | null } = {};
  if (patch.sourceInvoiceId) {
    const source = await getInvoiceById(userId, patch.sourceInvoiceId);
    if (!source) return fail(404, "notFound");
    const sourceError = validateSourceInvoice(source);
    if (sourceError) return fail(422, sourceError);
    resnapshot = { ...snapshotFromInvoice(source), notes: stripFulfillmentNote(source.notes), language: source.language ?? null };
  }

  // The template row is locked FOR UPDATE for the whole read-compute-write, so a
  // cron run (which locks the same row) cannot interleave with an edit / pause /
  // resume and the latest run period read here is still current at the write.
  return runInTransaction(async (tx) => {
  const [row] = await tx
    .select()
    .from(recurringInvoiceTemplate)
    .where(and(eq(recurringInvoiceTemplate.id, id), eq(recurringInvoiceTemplate.userId, userId)))
    .for("update");
  if (!row) return fail(404, "notFound");

  if (patch.startDate !== undefined && patch.startDate !== row.startDate && patch.startDate < today) {
    return fail(422, "startInPast");
  }

  const rule: ScheduleRule = {
    frequency: patch.frequency ?? (row.frequency as Frequency),
    startDate: patch.startDate ?? row.startDate,
    endDate: patch.endDate !== undefined ? patch.endDate : row.endDate,
    maxOccurrences: patch.maxOccurrences !== undefined ? patch.maxOccurrences : row.maxOccurrences,
  };
  const scheduleTouched =
    patch.frequency !== undefined ||
    patch.startDate !== undefined ||
    patch.endDate !== undefined ||
    patch.maxOccurrences !== undefined;
  if (scheduleTouched) {
    const scheduleError = validateSchedule(rule);
    if (scheduleError) return fail(422, scheduleError);
  }

  let status = row.status;
  let pausedReason = row.pausedReason;
  let resumed = false;
  if (patch.status === "paused" && row.status === "active") {
    status = "paused";
    pausedReason = "user";
  } else if (patch.status === "active" && row.status === "paused") {
    status = "active";
    pausedReason = null;
    resumed = true;
  }

  let nextRunDate = row.nextRunDate;
  if (status !== "paused" && (scheduleTouched || resumed)) {
    // Edit / resume rule: first occurrence later than the latest handled period
    // and on or after today, so no second draft can appear in a handled period.
    const latest = await latestRunPeriod(tx, row.id);
    nextRunDate = nextRunAfter({ ...rule, occurrencesCreated: row.occurrencesCreated }, latest, today);
    status = nextRunDate ? "active" : "finished";
    if (status === "active") pausedReason = null;
  }

  const set: Partial<typeof recurringInvoiceTemplate.$inferInsert> = {
    ...resnapshot,
    frequency: rule.frequency,
    startDate: rule.startDate,
    endDate: rule.endDate,
    maxOccurrences: rule.maxOccurrences,
    status,
    pausedReason,
    nextRunDate,
    updatedAt: now,
  };
  if (patch.paymentTermDays !== undefined) set.paymentTermDays = patch.paymentTermDays;
  if (patch.paymentMethod !== undefined) set.paymentMethod = patch.paymentMethod;
  if (patch.language !== undefined) set.language = patch.language;
  if (patch.notes !== undefined) set.notes = patch.notes;

  const [updated] = await tx
    .update(recurringInvoiceTemplate)
    .set(set)
    .where(and(eq(recurringInvoiceTemplate.id, id), eq(recurringInvoiceTemplate.userId, userId)))
    .returning();
  if (!updated) return fail(404, "notFound");
  const missed = await loadMissedPeriods(tx, userId, [updated.id]);
  return { ok: true, value: toTemplateDto(updated, missed.get(updated.id)) } as ServiceResult<RecurringTemplateDto>;
  });
}

export async function deleteTemplate(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(recurringInvoiceTemplate)
    .where(and(eq(recurringInvoiceTemplate.id, id), eq(recurringInvoiceTemplate.userId, userId)))
    .returning({ id: recurringInvoiceTemplate.id });
  return rows.length > 0;
}
