// lib/recurring/store.ts
// Drizzle implementation of RecurringStore (lib/recurring/run.ts). Each
// transaction goes through runInTransaction (db/transaction.ts: a Pool per call).
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { client, recurringInvoiceRun, recurringInvoiceTemplate } from "@/db/schema";
import { runInTransaction, type DbTransaction } from "@/db/transaction";
import { createId } from "@/lib/id";
import { insertDraftInvoice } from "@/lib/invoices/service";
import { toTemplateDto } from "@/lib/recurring/dto";
import type { MissedStore, MissedTemplate, MissedTx } from "@/lib/recurring/missed";
import type { DueTemplate, RecurringStore, RecurringTx } from "@/lib/recurring/run";

function txFor(tx: DbTransaction): RecurringTx {
  return {
    async lockTemplate(templateId) {
      const [row] = await tx
        .select({
          status: recurringInvoiceTemplate.status,
          nextRunDate: recurringInvoiceTemplate.nextRunDate,
          occurrencesCreated: recurringInvoiceTemplate.occurrencesCreated,
          maxOccurrences: recurringInvoiceTemplate.maxOccurrences,
        })
        .from(recurringInvoiceTemplate)
        .where(eq(recurringInvoiceTemplate.id, templateId))
        .for("update");
      return row ?? null;
    },
    async loadClient(userId, clientId) {
      const [row] = await tx
        .select()
        .from(client)
        .where(and(eq(client.id, clientId), eq(client.userId, userId)));
      return row ?? null;
    },
    async pauseTemplate(templateId, reason, now) {
      await tx
        .update(recurringInvoiceTemplate)
        .set({ status: "paused", pausedReason: reason, updatedAt: now })
        .where(eq(recurringInvoiceTemplate.id, templateId));
    },
    async recordMissed(templateId, userId, periodDates) {
      if (periodDates.length === 0) return [];
      const rows = await tx
        .insert(recurringInvoiceRun)
        .values(
          periodDates.map((periodDate) => ({
            id: createId(),
            templateId,
            userId,
            periodDate,
            status: "missed",
          }))
        )
        .onConflictDoNothing()
        .returning({ periodDate: recurringInvoiceRun.periodDate });
      return rows.map((r) => r.periodDate).sort();
    },
    async claimRun(templateId, userId, periodDate) {
      const id = createId();
      const rows = await tx
        .insert(recurringInvoiceRun)
        .values({ id, templateId, userId, periodDate, status: "created" })
        .onConflictDoNothing()
        .returning({ id: recurringInvoiceRun.id });
      return rows[0]?.id ?? null;
    },
    async insertDraft(userId, draft, now) {
      await insertDraftInvoice(tx, userId, draft, now);
    },
    async linkRunInvoice(runId, invoiceId) {
      await tx.update(recurringInvoiceRun).set({ invoiceId }).where(eq(recurringInvoiceRun.id, runId));
    },
    async advanceTemplate(templateId, expectedNextRunDate, patch, now) {
      const rows = await tx
        .update(recurringInvoiceTemplate)
        .set({
          nextRunDate: patch.nextRunDate,
          status: patch.status,
          updatedAt: now,
          ...(patch.created
            ? {
                occurrencesCreated: sql`${recurringInvoiceTemplate.occurrencesCreated} + 1`,
                lastRunAt: now,
              }
            : {}),
        })
        .where(
          and(
            eq(recurringInvoiceTemplate.id, templateId),
            eq(recurringInvoiceTemplate.status, "active"),
            eq(recurringInvoiceTemplate.nextRunDate, expectedNextRunDate)
          )
        )
        .returning({ id: recurringInvoiceTemplate.id });
      return rows.length > 0;
    },
  };
}

export const recurringStore: RecurringStore = {
  async selectDue(today, limit) {
    const rows = await db
      .select()
      .from(recurringInvoiceTemplate)
      .where(and(eq(recurringInvoiceTemplate.status, "active"), lte(recurringInvoiceTemplate.nextRunDate, today)))
      .orderBy(asc(recurringInvoiceTemplate.nextRunDate), asc(recurringInvoiceTemplate.id))
      .limit(limit);
    return rows as DueTemplate[];
  },
  transaction(fn) {
    return runInTransaction((tx) => fn(txFor(tx)));
  },
};

function missedTxFor(tx: DbTransaction): MissedTx {
  const base = txFor(tx);
  return {
    async lockTemplate(userId, templateId) {
      const [row] = await tx
        .select()
        .from(recurringInvoiceTemplate)
        .where(and(eq(recurringInvoiceTemplate.id, templateId), eq(recurringInvoiceTemplate.userId, userId)))
        .for("update");
      return (row as MissedTemplate | undefined) ?? null;
    },
    async loadRuns(templateId, periodDates) {
      return tx
        .select({ periodDate: recurringInvoiceRun.periodDate, status: recurringInvoiceRun.status })
        .from(recurringInvoiceRun)
        .where(and(eq(recurringInvoiceRun.templateId, templateId), inArray(recurringInvoiceRun.periodDate, periodDates)));
    },
    async dismissRuns(templateId, periodDates) {
      const rows = await tx
        .update(recurringInvoiceRun)
        .set({ status: "skipped" })
        .where(
          and(
            eq(recurringInvoiceRun.templateId, templateId),
            inArray(recurringInvoiceRun.periodDate, periodDates),
            eq(recurringInvoiceRun.status, "missed")
          )
        )
        .returning({ periodDate: recurringInvoiceRun.periodDate });
      return rows.map((r) => r.periodDate);
    },
    loadClient: base.loadClient,
    async claimMissedRun(templateId, periodDate) {
      const rows = await tx
        .update(recurringInvoiceRun)
        .set({ status: "created" })
        .where(
          and(
            eq(recurringInvoiceRun.templateId, templateId),
            eq(recurringInvoiceRun.periodDate, periodDate),
            eq(recurringInvoiceRun.status, "missed")
          )
        )
        .returning({ id: recurringInvoiceRun.id });
      return rows[0]?.id ?? null;
    },
    insertDraft: base.insertDraft,
    linkRunInvoice: base.linkRunInvoice,
    async addCreated(templateId, count, finish, now) {
      await tx
        .update(recurringInvoiceTemplate)
        .set({
          occurrencesCreated: sql`${recurringInvoiceTemplate.occurrencesCreated} + ${count}`,
          updatedAt: now,
          ...(finish ? { status: "finished", nextRunDate: null } : {}),
        })
        .where(eq(recurringInvoiceTemplate.id, templateId));
    },
    async loadDto(userId, templateId) {
      const [row] = await tx
        .select()
        .from(recurringInvoiceTemplate)
        .where(and(eq(recurringInvoiceTemplate.id, templateId), eq(recurringInvoiceTemplate.userId, userId)));
      const missed = await tx
        .select({ periodDate: recurringInvoiceRun.periodDate })
        .from(recurringInvoiceRun)
        .where(and(eq(recurringInvoiceRun.templateId, templateId), eq(recurringInvoiceRun.status, "missed")))
        .orderBy(asc(recurringInvoiceRun.periodDate));
      return toTemplateDto(row, missed.map((m) => m.periodDate));
    },
  };
}

export const recurringMissedStore: MissedStore = {
  transaction(fn) {
    return runInTransaction((tx) => fn(missedTxFor(tx)));
  },
};
