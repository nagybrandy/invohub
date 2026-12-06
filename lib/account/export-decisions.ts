// lib/account/export-decisions.ts
// GDPR right of access / portability: the explicit include/exclude decision
// for EVERY table in db/schema.ts. lib/account/export.test.ts fails when a
// table exists in the schema without an entry here, so a new user-scoped
// table cannot silently be left out of (or leaked into) the export.
//
// "include"  -> exported by lib/account/export.ts under `exportKey`;
//               `omit` lists columns that are never exported (secrets).
// "exclude"  -> never exported; `reason` says why.
//
// Secrets that must never appear in the file: NAV technical-user credentials
// (company.navTechnicalUser/Password/XmlSignKey/XmlChangeKey), API key
// hashes + public keys, session tokens, OAuth tokens and password hashes
// (account), invite token hashes. Payment gateway: this app stores no gateway
// credentials, only Stripe object ids in `subscription`, which are exported
// as the person's own billing record.

export type ExportDecision =
  | { decision: "include"; exportKey: string; omit?: readonly string[]; note?: string }
  | { decision: "exclude"; reason: string };

export const ACCOUNT_EXPORT_DECISIONS: Record<string, ExportDecision> = {
  user: { decision: "include", exportKey: "profile", note: "name, e-mail, created at, role" },
  session: { decision: "exclude", reason: "Session tokens are credentials." },
  account: { decision: "exclude", reason: "Password hash and OAuth tokens are credentials." },
  verification: { decision: "exclude", reason: "One-time verification codes; not user data." },
  company: {
    decision: "include",
    exportKey: "companies",
    omit: ["navTechnicalUser", "navTechnicalPassword", "navXmlSignKey", "navXmlChangeKey"],
  },
  client: { decision: "include", exportKey: "clients" },
  product: { decision: "include", exportKey: "products" },
  invoice: { decision: "include", exportKey: "invoices", note: "drafts, storno and helyesbítő included" },
  invoice_line_item: { decision: "include", exportKey: "invoices[].lineItems" },
  document_sequence: { decision: "include", exportKey: "documentSequences" },
  nav_submission: { decision: "include", exportKey: "invoices[].navSubmissions" },
  invoice_pdf_template: { decision: "include", exportKey: "invoicePdfTemplates" },
  email_template: { decision: "include", exportKey: "emailTemplates" },
  payment_reminder_schedule: { decision: "include", exportKey: "paymentReminderSchedules" },
  incoming_invoice: { decision: "include", exportKey: "incomingInvoices" },
  receipt: { decision: "include", exportKey: "receipts" },
  receipt_line_item: { decision: "include", exportKey: "receipts[].lineItems" },
  nav_receipt_submission: { decision: "include", exportKey: "navReceiptSubmissions" },
  notification: { decision: "include", exportKey: "notifications" },
  api_key: {
    decision: "include",
    exportKey: "apiKeys",
    omit: ["publicKey", "secretHash"],
    note: "name, enabled, dates only",
  },
  idempotency_key: { decision: "exclude", reason: "Technical replay store of API responses, not personal data." },
  exchange_rate: { decision: "exclude", reason: "Shared MNB rates, not user data." },
  bank_statement_import: { decision: "include", exportKey: "bankStatementImports" },
  bank_transaction: { decision: "include", exportKey: "bankTransactions" },
  bank_match: { decision: "include", exportKey: "bankMatches" },
  bank_match_event: { decision: "include", exportKey: "bankMatchEvents" },
  workspace_access: { decision: "include", exportKey: "workspaceAccess", note: "grants on this account and grants held by the person" },
  workspace_invite: { decision: "include", exportKey: "workspaceInvites", omit: ["tokenHash"] },
  company_directory: { decision: "exclude", reason: "Shared public NAV registry cache, not user data." },
  partner_search_audit: { decision: "include", exportKey: "partnerSearchAudit" },
  assistant_conversation: { decision: "include", exportKey: "assistantConversations" },
  assistant_message: { decision: "include", exportKey: "assistantConversations[].messages" },
  assistant_pending_action: { decision: "include", exportKey: "assistantPendingActions" },
  assistant_usage: { decision: "include", exportKey: "assistantUsage" },
  assistant_attachment: {
    decision: "include",
    exportKey: "assistantAttachments",
    omit: ["dataUri"],
    note: "metadata only; the file bytes are omitted to keep the export small",
  },
  assistant_action: { decision: "include", exportKey: "assistantActions" },
  subscription: { decision: "include", exportKey: "subscription" },
  stripe_event: { decision: "exclude", reason: "Global webhook dedupe ledger, not user-scoped." },
  subscription_invoice_job: { decision: "include", exportKey: "subscriptionInvoiceJobs" },
  ops_alert: { decision: "exclude", reason: "Operator alert dedupe, not user data." },
  rate_limit_bucket: { decision: "exclude", reason: "Technical counters, not user data." },
};
