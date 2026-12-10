// lib/account/data-export.ts
// Self-serve data export (GDPR Art. 15 right of access / Art. 20 portability):
// everything InvoHub stores about ONE person's own billing account, as one
// JSON document. Which tables go in, and which columns never do, is decided
// table by table in lib/account/export-decisions.ts (guarded by a test).
//
// The whole payload is built in memory. That is fine for an EV-sized account
// (thousands of invoices => a few MB); if accounts grow far beyond that this
// should become a streamed/chunked response.
import { and, eq, getTableColumns, inArray, isNull, or, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  apiKey,
  assistantAction,
  assistantAttachment,
  assistantConversation,
  assistantMessage,
  assistantPendingAction,
  assistantUsage,
  bankMatch,
  appEvent,
  bankMatchEvent,
  onlinePayment,
  onlinePaymentAccount,
  bankStatementImport,
  bankTransaction,
  client,
  company,
  documentSequence,
  emailTemplate,
  incomingInvoice,
  invoice,
  invoiceLineItem,
  invoicePdfTemplate,
  navReceiptSubmission,
  navSubmission,
  notification,
  partnerSearchAudit,
  paymentReminderSchedule,
  product,
  receipt,
  receiptLineItem,
  recurringInvoiceRun,
  recurringInvoiceTemplate,
  subscription,
  subscriptionInvoiceJob,
  user,
  workspaceAccess,
  workspaceInvite,
  webshopConnection,
  webshopOrderLink,
} from "@/db/schema";
import { ACCOUNT_EXPORT_DECISIONS } from "@/lib/account/export-decisions";

export const ACCOUNT_EXPORT_SCHEMA_VERSION = 1;

const README =
  "InvoHub personal data export. One JSON object: `profile` is the person, " +
  "every other key is a list of records stored for this account (invoices " +
  "carry their lineItems and navSubmissions, receipts their lineItems, " +
  "assistantConversations their messages). Dates are ISO 8601 UTC strings, " +
  "amounts are decimal strings as stored. Secrets (NAV technical-user " +
  "credentials, API key secrets, session tokens, password hashes) are " +
  "deliberately not part of the export. Issued invoices are retained by " +
  "law (Afa tv. 179., Szamv. tv. 169.) even after account closure.";

type Row = Record<string, unknown>;

/** The omit list the decisions file declares for a SQL table name. */
function omitFor(tableName: string): readonly string[] {
  const d = ACCOUNT_EXPORT_DECISIONS[tableName];
  return d && d.decision === "include" ? (d.omit ?? []) : [];
}

/** SELECT every column except the secret ones: they never leave the DB. */
async function load(table: PgTable, tableName: string, where: SQL | undefined): Promise<Row[]> {
  const omit = omitFor(tableName);
  const fields = Object.fromEntries(
    Object.entries(getTableColumns(table)).filter(([key]) => !omit.includes(key))
  );
  const query = db.select(fields as never).from(table);
  return (await (where ? query.where(where) : query)) as Row[];
}

const CHUNK = 1000;
async function loadByIds(
  table: PgTable,
  tableName: string,
  column: Parameters<typeof inArray>[0],
  ids: string[]
): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    out.push(...(await load(table, tableName, inArray(column, ids.slice(i, i + CHUNK)))));
  }
  return out;
}

function groupBy(rows: Row[], key: string): Map<string, Row[]> {
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    const k = String(row[key]);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

function sortOrdered(rows: Row[]): Row[] {
  return [...rows].sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));
}

export type AccountExport = {
  schemaVersion: number;
  exportedAt: string;
  readme: string;
  profile: Row;
  [section: string]: unknown;
};

/** Builds the export for one person's own account; null if the user is gone. */
export async function buildAccountExport(userId: string, now: Date = new Date()): Promise<AccountExport | null> {
  const [profile] = await load(user, "user", eq(user.id, userId));
  if (!profile) return null;

  // Same visibility rule as lib/assistant/store.ts (actorFilter): in your own
  // account only the chats you had yourself (no actor); in someone else's
  // account only the chats where YOU were the actor. A member's or
  // accountant's private chat inside this account is not the owner's data.
  const mineAssistant = (t: typeof assistantConversation | typeof assistantAction) =>
    or(and(eq(t.userId, userId), isNull(t.actorId)), eq(t.actorId, userId));

  const [
    companies,
    clients,
    products,
    invoices,
    documentSequences,
    invoicePdfTemplates,
    emailTemplates,
    paymentReminderSchedules,
    incomingInvoices,
    receipts,
    navReceiptSubmissions,
    notifications,
    apiKeys,
    bankStatementImports,
    bankTransactions,
    bankMatches,
    bankMatchEvents,
    access,
    invites,
    partnerAudit,
    analyticsEvents,
    conversations,
    usage,
    actions,
    subscriptions,
    subscriptionJobs,
    recurringTemplates,
    recurringRuns,
    webshopConnections,
    webshopOrderLinks,
    onlinePaymentAccounts,
    onlinePayments,
  ] = await Promise.all([
    load(company, "company", eq(company.userId, userId)),
    load(client, "client", eq(client.userId, userId)),
    load(product, "product", eq(product.userId, userId)),
    load(invoice, "invoice", eq(invoice.userId, userId)),
    load(documentSequence, "document_sequence", eq(documentSequence.userId, userId)),
    load(invoicePdfTemplate, "invoice_pdf_template", eq(invoicePdfTemplate.userId, userId)),
    load(emailTemplate, "email_template", eq(emailTemplate.userId, userId)),
    load(paymentReminderSchedule, "payment_reminder_schedule", eq(paymentReminderSchedule.userId, userId)),
    load(incomingInvoice, "incoming_invoice", eq(incomingInvoice.userId, userId)),
    load(receipt, "receipt", eq(receipt.userId, userId)),
    load(navReceiptSubmission, "nav_receipt_submission", eq(navReceiptSubmission.userId, userId)),
    load(notification, "notification", eq(notification.userId, userId)),
    load(apiKey, "api_key", eq(apiKey.userId, userId)),
    load(bankStatementImport, "bank_statement_import", eq(bankStatementImport.userId, userId)),
    load(bankTransaction, "bank_transaction", eq(bankTransaction.userId, userId)),
    load(bankMatch, "bank_match", eq(bankMatch.userId, userId)),
    load(bankMatchEvent, "bank_match_event", eq(bankMatchEvent.userId, userId)),
    load(
      workspaceAccess,
      "workspace_access",
      or(eq(workspaceAccess.accountUserId, userId), eq(workspaceAccess.granteeUserId, userId))
    ),
    load(workspaceInvite, "workspace_invite", eq(workspaceInvite.accountUserId, userId)),
    load(partnerSearchAudit, "partner_search_audit", eq(partnerSearchAudit.viewerUserId, userId)),
    load(appEvent, "app_event", eq(appEvent.userId, userId)),
    load(assistantConversation, "assistant_conversation", mineAssistant(assistantConversation)),
    load(assistantUsage, "assistant_usage", eq(assistantUsage.userId, userId)),
    load(assistantAction, "assistant_action", mineAssistant(assistantAction)),
    load(subscription, "subscription", eq(subscription.userId, userId)),
    load(subscriptionInvoiceJob, "subscription_invoice_job", eq(subscriptionInvoiceJob.userId, userId)),
    load(recurringInvoiceTemplate, "recurring_invoice_template", eq(recurringInvoiceTemplate.userId, userId)),
    load(recurringInvoiceRun, "recurring_invoice_run", eq(recurringInvoiceRun.userId, userId)),
    load(webshopConnection, "webshop_connection", eq(webshopConnection.userId, userId)),
    load(webshopOrderLink, "webshop_order_link", eq(webshopOrderLink.userId, userId)),
    load(onlinePaymentAccount, "online_payment_account", eq(onlinePaymentAccount.userId, userId)),
    load(onlinePayment, "online_payment", eq(onlinePayment.userId, userId)),
  ]);

  // Child tables are reached through the parent ids loaded above, so another
  // account's rows can never be pulled in.
  const invoiceIds = invoices.map((r) => String(r.id));
  const receiptIds = receipts.map((r) => String(r.id));
  const conversationIds = conversations.map((r) => String(r.id));
  const [invoiceItems, navSubmissions, receiptItems, messages, pendingActions, attachments] = await Promise.all([
    loadByIds(invoiceLineItem, "invoice_line_item", invoiceLineItem.invoiceId, invoiceIds),
    loadByIds(navSubmission, "nav_submission", navSubmission.invoiceId, invoiceIds),
    loadByIds(receiptLineItem, "receipt_line_item", receiptLineItem.receiptId, receiptIds),
    loadByIds(assistantMessage, "assistant_message", assistantMessage.conversationId, conversationIds),
    loadByIds(assistantPendingAction, "assistant_pending_action", assistantPendingAction.conversationId, conversationIds),
    loadByIds(assistantAttachment, "assistant_attachment", assistantAttachment.conversationId, conversationIds),
  ]);

  const itemsByInvoice = groupBy(invoiceItems, "invoiceId");
  const subsByInvoice = groupBy(navSubmissions, "invoiceId");
  const itemsByReceipt = groupBy(receiptItems, "receiptId");
  const messagesByConversation = groupBy(messages, "conversationId");

  return {
    schemaVersion: ACCOUNT_EXPORT_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    readme: README,
    profile,
    companies,
    clients,
    products,
    invoices: invoices.map((inv) => ({
      ...inv,
      lineItems: sortOrdered(itemsByInvoice.get(String(inv.id)) ?? []),
      navSubmissions: subsByInvoice.get(String(inv.id)) ?? [],
    })),
    documentSequences,
    invoicePdfTemplates,
    emailTemplates,
    paymentReminderSchedules,
    incomingInvoices,
    receipts: receipts.map((r) => ({
      ...r,
      lineItems: sortOrdered(itemsByReceipt.get(String(r.id)) ?? []),
    })),
    navReceiptSubmissions,
    notifications,
    apiKeys,
    bankStatementImports,
    bankTransactions,
    bankMatches,
    bankMatchEvents,
    workspaceAccess: access,
    workspaceInvites: invites,
    partnerSearchAudit: partnerAudit,
    analyticsEvents,
    assistantConversations: conversations.map((c) => ({
      ...c,
      messages: messagesByConversation.get(String(c.id)) ?? [],
    })),
    assistantPendingActions: pendingActions,
    assistantUsage: usage,
    assistantAttachments: attachments,
    assistantActions: actions,
    subscription: subscriptions[0] ?? null,
    subscriptionInvoiceJobs: subscriptionJobs,
    recurringInvoiceTemplates: recurringTemplates,
    recurringInvoiceRuns: recurringRuns,
    webshopConnections,
    webshopOrderLinks,
    onlinePaymentAccounts,
    onlinePayments,
  };
}

export function exportFilename(now: Date = new Date()): string {
  return `invohub-export-${now.toISOString().slice(0, 10)}.json`;
}
