// lib/account/deletion-plan.ts
// PURE description of what account closure would do to each table. It is a
// plan for display and review — it does no I/O, imports nothing from "@/db",
// and is NOT wired to any route, job or cron (a test enforces that). The
// executable closure remains lib/account/closure.ts (admin-only, existing).
//
// Every `legalConfirm: true` entry is a legal judgement that a Hungarian
// lawyer / tax professional must confirm; see
// docs/decisions/2026-11-08-self-serve-account-deletion.md.
import { accountRetentionUntil } from "@/lib/account/retention";

export type ClassificationAction = "retain" | "anonymise" | "delete" | "split" | "not-account-data";

export type TableClassification = {
  action: ClassificationAction;
  /** True when the decision is a legal judgement awaiting lawyer confirmation. */
  legalConfirm: boolean;
  note: string;
};

/** One decision per table in db/schema.ts (a test fails if a table has none). */
export const ACCOUNT_DATA_CLASSIFICATION: Record<string, TableClassification> = {
  user: { action: "anonymise", legalConfirm: false, note: "e-mail, name, image replaced; row kept as FK anchor, never hard-deleted." },
  session: { action: "delete", legalConfirm: false, note: "Login sessions." },
  account: { action: "delete", legalConfirm: false, note: "Password hash / OAuth tokens; sign-in becomes impossible." },
  verification: { action: "delete", legalConfirm: false, note: "E-mail verification / reset tokens." },
  company: { action: "retain", legalConfirm: true, note: "Seller data as printed on retained invoices; NAV technical credentials and invoice e-mail prefs wiped." },
  client: { action: "split", legalConfirm: true, note: "Kept only when a retained invoice references it (buyer e-mail cleared); otherwise deleted." },
  product: { action: "delete", legalConfirm: false, note: "Line items snapshot description, price and VAT." },
  invoice: { action: "split", legalConfirm: true, note: "Issued invoices (incl. storno / helyesbítő) retained; drafts deleted." },
  invoice_line_item: { action: "retain", legalConfirm: true, note: "Retained with its invoice; draft items go with the draft." },
  document_sequence: { action: "retain", legalConfirm: true, note: "Numbering continuity evidence." },
  nav_submission: { action: "retain", legalConfirm: true, note: "NAV transaction ids / answers for issued invoices." },
  invoice_pdf_template: { action: "retain", legalConfirm: false, note: "Appearance of issued documents." },
  email_template: { action: "delete", legalConfirm: false, note: "User-authored e-mail texts." },
  payment_reminder_schedule: { action: "delete", legalConfirm: false, note: "Reminder schedules." },
  incoming_invoice: { action: "retain", legalConfirm: true, note: "Received (cost) invoices; lawyer to decide retain vs export-then-delete." },
  webshop_connection: { action: "delete", legalConfirm: false, note: "Webshop connections; the linked API key is deleted with the account's keys." },
  webshop_order_link: { action: "delete", legalConfirm: true, note: "Order-to-invoice links and order snapshots (buyer data); issued invoices keep their own copy and are retained." },
  webshop_pending_refund: { action: "delete", legalConfirm: false, note: "Transient refund queue." },
  receipt: { action: "retain", legalConfirm: true, note: "Nyugta." },
  receipt_line_item: { action: "retain", legalConfirm: true, note: "Retained with its receipt." },
  nav_receipt_submission: { action: "retain", legalConfirm: true, note: "Daily NAV receipt reports." },
  notification: { action: "delete", legalConfirm: false, note: "In-app notifications." },
  api_key: { action: "delete", legalConfirm: false, note: "Integration keys." },
  idempotency_key: { action: "delete", legalConfirm: false, note: "Replay store." },
  exchange_rate: { action: "not-account-data", legalConfirm: false, note: "Shared public MNB rates." },
  workspace_access: { action: "delete", legalConfirm: false, note: "Grants into and out of the account." },
  workspace_invite: { action: "delete", legalConfirm: false, note: "Invitations (contain e-mail addresses)." },
  company_directory: { action: "not-account-data", legalConfirm: false, note: "Shared public NAV taxpayer registry cache." },
  company_directory_exclusion: { action: "not-account-data", legalConfirm: false, note: "C3 opt-out list: public törzsszám + recording admin id." },
  company_directory_backfill_check: { action: "not-account-data", legalConfirm: false, note: "C1 sweep memory: public törzsszám + outcome only, no account link." },
  account_deletion_request: { action: "retain", legalConfirm: true, note: "Record of who asked and when; retention period to be confirmed." },
  // Added 2026-12-08 when rebased onto main. closure.ts does NOT yet handle these
  // tables; extending it is part of the closure-job PR (ADR step 4).
  assistant_conversation: { action: "delete", legalConfirm: false, note: "AI assistant chats (user messages)." },
  assistant_message: { action: "delete", legalConfirm: false, note: "Messages of the assistant chats." },
  assistant_attachment: { action: "delete", legalConfirm: false, note: "Files uploaded to the assistant." },
  assistant_pending_action: { action: "delete", legalConfirm: false, note: "Unconfirmed assistant actions." },
  assistant_action: { action: "delete", legalConfirm: true, note: "Audit log of assistant actions; lawyer to confirm no retention duty." },
  assistant_usage: { action: "delete", legalConfirm: false, note: "Token usage counters." },
  bank_statement_import: { action: "delete", legalConfirm: true, note: "Imported bank statements; lawyer to confirm (payment evidence for retained invoices?)." },
  bank_transaction: { action: "delete", legalConfirm: true, note: "Bank transactions from imports; same question as bank_statement_import." },
  bank_match: { action: "delete", legalConfirm: true, note: "Invoice-payment matches; same question as bank_statement_import." },
  bank_match_event: { action: "delete", legalConfirm: true, note: "Match review history; same question as bank_statement_import." },
  recurring_invoice_template: { action: "delete", legalConfirm: false, note: "Templates; issued invoices are retained on their own." },
  recurring_invoice_run: { action: "delete", legalConfirm: false, note: "Run log of recurring invoices." },
  subscription: { action: "retain", legalConfirm: true, note: "InvoHub's own billing record (Stripe); our accounting duty, not the user's." },
  subscription_invoice_job: { action: "retain", legalConfirm: true, note: "Pending invoices InvoHub issues to the user; our accounting duty." },
  online_payment_account: { action: "delete", legalConfirm: false, note: "Link to the user's own Stripe account; the Stripe account itself stays theirs." },
  online_payment: { action: "retain", legalConfirm: true, note: "Card payment records of retained invoices (payment evidence)." },
  stripe_event: { action: "not-account-data", legalConfirm: false, note: "Webhook replay log keyed by Stripe event id." },
  admin_step_up: { action: "delete", legalConfirm: false, note: "Admin 2FA state; cascades with the session row." },
  app_event: { action: "anonymise", legalConfirm: false, note: "Product analytics; closure nulls user_id, raw rows purged after 12 months." },
  app_event_daily: { action: "not-account-data", legalConfirm: false, note: "Daily counts, no user id." },
  partner_search_audit: { action: "retain", legalConfirm: true, note: "Security audit of partner lookups; retention period to be confirmed." },
  ops_alert: { action: "not-account-data", legalConfirm: false, note: "Operator cron alerts." },
  rate_limit_bucket: { action: "not-account-data", legalConfirm: false, note: "Short-lived rate-limit counters." },
};

export type ClosurePlanInput = {
  closedAt: Date;
  invoices: ReadonlyArray<{ id: string; status: string; issueDate: string | Date | null; clientId: string | null }>;
  clientIds: ReadonlyArray<string>;
  /** Row counts for tables that are classified as a whole (keyed by SQL table name). */
  counts: Readonly<Record<string, number>>;
};

export type ClosurePlanRow = {
  table: string;
  action: ClassificationAction;
  legalConfirm: boolean;
  retain: number;
  anonymise: number;
  delete: number;
};

export type ClosurePlan = {
  /** Always false: a plan never executes anything. */
  executed: false;
  /** The whole plan rests on the 8-year default, which the lawyer must confirm. */
  legalConfirm: true;
  tables: ClosurePlanRow[];
  retainedClientIds: string[];
  retentionUntil: Date;
};

export function planAccountClosure(input: ClosurePlanInput): ClosurePlan {
  const retainedInvoices = input.invoices.filter((i) => i.status !== "draft");
  const draftCount = input.invoices.length - retainedInvoices.length;
  const retainedClientIds = [
    ...new Set(retainedInvoices.map((i) => i.clientId).filter((id): id is string => !!id)),
  ].filter((id) => input.clientIds.includes(id));

  const tables: ClosurePlanRow[] = Object.entries(ACCOUNT_DATA_CLASSIFICATION).map(([table, c]) => {
    const row: ClosurePlanRow = { table, action: c.action, legalConfirm: c.legalConfirm, retain: 0, anonymise: 0, delete: 0 };
    if (table === "user") {
      row.anonymise = 1;
    } else if (table === "invoice") {
      row.retain = retainedInvoices.length;
      row.delete = draftCount;
    } else if (table === "client") {
      row.retain = retainedClientIds.length;
      row.anonymise = retainedClientIds.length; // buyer e-mail cleared
      row.delete = input.clientIds.length - retainedClientIds.length;
    } else {
      const n = input.counts[table] ?? 0;
      if (c.action === "delete") row.delete = n;
      else if (c.action === "retain") row.retain = n;
    }
    return row;
  });

  return {
    executed: false,
    legalConfirm: true,
    tables,
    retainedClientIds,
    retentionUntil: accountRetentionUntil(
      retainedInvoices.map((i) => i.issueDate),
      input.closedAt,
    ),
  };
}
