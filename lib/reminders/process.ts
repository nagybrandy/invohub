// lib/reminders/process.ts
// Scans overdue invoices and sends payment reminder emails.
//
// This runs unattended from Vercel cron (app/api/reminders/run+api.ts), so
// nothing a single user or a single invoice does may end the run: one
// unreachable SMTP host or one bad row used to abort the loop and leave
// every later user unprocessed until the next tick. Failures are isolated,
// counted, and reported per item instead.
import { payLinkForEmail } from "@/lib/payments/online/pay-link";
import { addDays, isBefore, parseISO } from "date-fns";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { invoice, paymentReminderSchedule } from "@/db/schema";
import { listClients } from "@/lib/clients/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { sendEmail } from "@/lib/email/send";
import { resolveSenderIdentity } from "@/lib/email/sender";
import { renderEmailBodies, renderTemplate } from "@/lib/email/templates/render";
import { getEmailTemplateByType } from "@/lib/email/templates/service";
import { calculateInvoiceTotals, formatCurrency } from "@/lib/invoices/calculations";
import { INVOICE_LIST_MAX_LIMIT } from "@/lib/invoices/constants";
import { listInvoices } from "@/lib/invoices/service";

export type ReminderProcessResult = {
  processed: number;
  sent: number;
  /** Items that were due but did not go out (or whose bookkeeping failed). */
  failed: number;
  errors: string[];
  /** Structured per-user failures for the ops alert (lib/monitoring/cron-alert.ts). Not part of the HTTP response. */
  failures: { id: string; error: unknown }[];
  /** Users this run looked at. */
  usersTotal: number;
};

function errorMessage(e: unknown): string {
  return e instanceof Error && e.message ? e.message : String(e);
}

export async function processPaymentReminders(
  userId?: string
): Promise<ReminderProcessResult> {
  const result: ReminderProcessResult = { processed: 0, sent: 0, failed: 0, errors: [], failures: [], usersTotal: 0 };
  const now = new Date();

  const fail = (message: string, uid: string, error?: unknown) => {
    result.failed += 1;
    result.errors.push(message);
    result.failures.push({ id: uid, error: error ?? new Error(message) });
    console.warn(`[reminders] ${message}`);
  };

  const schedules = await db.select().from(paymentReminderSchedule).where(
    userId
      ? eq(paymentReminderSchedule.userId, userId)
      : eq(paymentReminderSchedule.enabled, true)
  );

  const usersToProcess = userId
    ? [userId]
    : [...new Set(schedules.map((s) => s.userId))];
  result.usersTotal = usersToProcess.length;

  for (const uid of usersToProcess) {
    try {
      const userSchedules = schedules.filter((s) => s.userId === uid && s.enabled);
      const defaultSchedule = userSchedules.find((s) => !s.invoiceId);
      const { invoices } = await listInvoices(uid, { limit: INVOICE_LIST_MAX_LIMIT });
      const company = await getCompanyByUserId(uid);
      // Same From-name/Reply-To for every reminder this user sends in this
      // run — resolved once per user, not once per invoice.
      const sender = await resolveSenderIdentity(uid, company);
      const clients = await listClients(uid);
      const clientsById = new Map(clients.map((c) => [c.id, c]));

      // One template per user, not one per invoice: it never varies within
      // the loop, and every extra query is another way for the run to die.
      let template: Awaited<ReturnType<typeof getEmailTemplateByType>> | null = null;
      let templateLoaded = false;

      for (const inv of invoices) {
        if (inv.status === "paid" || inv.status === "cancelled" || inv.status === "draft") {
          continue;
        }

        const dueDate = parseISO(inv.dueDate);
        if (!isBefore(dueDate, now)) continue;

        const schedule =
          userSchedules.find((s) => s.invoiceId === inv.id) ?? defaultSchedule;
        if (!schedule) continue;
        if (schedule.remindersSent >= schedule.maxReminders) continue;

        const lastSent = schedule.lastSentAt ?? new Date(0);
        const nextDue = addDays(lastSent, schedule.intervalDays);
        if (!isBefore(nextDue, now)) continue;

        result.processed += 1;

        try {
          const recipientEmail = (inv.clientId ? clientsById.get(inv.clientId)?.email : undefined)?.trim();
          if (!recipientEmail) {
            const message = `Skipped reminder for invoice ${inv.invoiceNumber}: client "${inv.clientName}" has no email on file.`;
            result.errors.push(message);
            console.warn(`[reminders] ${message}`);
            continue;
          }

          if (!templateLoaded) {
            template = await getEmailTemplateByType(uid, "payment_reminder");
            templateLoaded = true;
          }
          if (!template) {
            result.errors.push(`No template for user ${uid}`);
            continue;
          }

          const totals = calculateInvoiceTotals(inv.lineItems);
          const vars = {
            invoiceNumber: inv.invoiceNumber,
            clientName: inv.clientName,
            total: formatCurrency(totals.totalAmount, inv.currency),
            dueDate: inv.dueDate,
            paymentLink: await payLinkForEmail(uid, inv),
            companyName: company?.name ?? "InvoHub",
          };

          const bodies = renderEmailBodies(template, vars);
          const sendResult = await sendEmail({
            to: recipientEmail,
            subject: renderTemplate(template.subject, vars),
            html: bodies.html,
            text: bodies.text,
            fromName: sender.fromName,
            replyTo: sender.replyTo,
          });

          if (!sendResult.ok) {
            fail(
              `Reminder for invoice ${inv.invoiceNumber} was refused: ${sendResult.error ?? "unknown send error"}`,
              uid,
              new Error(sendResult.error ?? "unknown send error")
            );
            continue;
          }

          result.sent += 1;

          // From here the mail is already in the client's inbox. If the
          // bookkeeping below fails, the schedule still looks untouched, so
          // the next run will send the very same reminder again — say so
          // plainly rather than letting a silent duplicate go out.
          try {
            await db
              .update(paymentReminderSchedule)
              .set({
                remindersSent: schedule.remindersSent + 1,
                lastSentAt: now,
                updatedAt: now,
              })
              .where(eq(paymentReminderSchedule.id, schedule.id));

            // Never force "overdue" onto an invoice that's already
            // partially_paid — that status carries the partial-payment signal
            // (see lib/invoices/payment-status.ts), and unconditionally
            // overwriting it here silently discarded that the client had paid
            // something.
            if (inv.status !== "partially_paid") {
              await db
                .update(invoice)
                .set({ status: "overdue", updatedAt: now })
                .where(and(eq(invoice.id, inv.id), eq(invoice.userId, uid)));
            }
          } catch (e) {
            fail(
              `Reminder for invoice ${inv.invoiceNumber} was sent but its bookkeeping failed: ${errorMessage(e)}. ` +
                `The next run may send a duplicate — check the schedule row before it does.`,
              uid,
              e
            );
          }
        } catch (e) {
          fail(`Reminder for invoice ${inv.invoiceNumber} failed: ${errorMessage(e)}`, uid, e);
        }
      }
    } catch (e) {
      fail(`Reminders for user ${uid} could not be processed: ${errorMessage(e)}`, uid, e);
    }
  }

  return result;
}
