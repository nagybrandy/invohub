// lib/recurring/origin.ts
// Recurring origin of a draft: looked up through the run table by invoice_id
// (not through the template, which may have been deleted since).
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { recurringInvoiceRun } from "@/db/schema";

export type RecurringOrigin = { periodDate: string; templateId: string | null };

export async function getRecurringOrigin(userId: string, invoiceId: string): Promise<RecurringOrigin | null> {
  const [row] = await db
    .select({ periodDate: recurringInvoiceRun.periodDate, templateId: recurringInvoiceRun.templateId })
    .from(recurringInvoiceRun)
    .where(and(eq(recurringInvoiceRun.invoiceId, invoiceId), eq(recurringInvoiceRun.userId, userId)))
    .limit(1);
  return row ?? null;
}
