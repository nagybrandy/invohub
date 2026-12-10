// lib/account/export-decisions.ts
// GDPR right of access / portability: the explicit include/exclude decision
// for EVERY table in db/schema.ts. lib/account/data-export.test.ts fails when a
// table exists in the schema without an entry here, so a new user-scoped
// table cannot silently be left out of (or leaked into) the export.
//
// "include"  -> exported by lib/account/data-export.ts under `exportKey`;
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
  account_deletion_request: { decision: "exclude", reason: "The person's own closure request; its status is shown in Beállítások → Fiók. Free-text reason deliberately not re-exported." },
  account: { decision: "exclude", reason: "Password hash and OAuth tokens are credentials." },
  verification: { decision: "exclude", reason: "One-time verification codes; not user data." },
  company: {
    decision: "include",
    exportKey: "companies",
    omit: ["navTechnicalUser", "navTechnicalPassword", "navXmlSignKey", "navXmlChangeKey"],
  },
  client: { decision: "include", exportKey: "clients" },
  product: { decision: "include", exportKey: "products" },
  invoice: { decision: "include", exportKey: "invoices", note: "drafts, storno and helyesbítő included", omit: ["payToken"] },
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
  online_payment_account: { decision: "include", exportKey: "onlinePaymentAccounts", omit: ["secret"], note: "connected Stripe account id / Barion payee and status; Barion POSKey never exported" },
  online_payment: { decision: "include", exportKey: "onlinePayments", note: "online card checkouts of the account's invoices" },
  workspace_access: { decision: "include", exportKey: "workspaceAccess", note: "grants on this account and grants held by the person" },
  workspace_invite: { decision: "include", exportKey: "workspaceInvites", omit: ["tokenHash"] },
  webshop_connection: { decision: "include", exportKey: "webshopConnections" },
  webshop_order_link: { decision: "include", exportKey: "webshopOrderLinks" },
  webshop_pending_refund: { decision: "exclude", reason: "Transient queue of refunds that arrived before their order; each row is consumed when the order link appears." },
  company_directory: { decision: "exclude", reason: "Shared public NAV registry cache, not user data." },
  company_directory_exclusion: { decision: "exclude", reason: "C3 opt-out list of the shared directory, not account data." },
  company_directory_backfill_check: { decision: "exclude", reason: "C1 sweep memory: public törzsszám + outcome only, no account link." },
  partner_search_audit: { decision: "include", exportKey: "partnerSearchAudit" },
  admin_step_up: { decision: "exclude", reason: "Admin second-factor state per session (code hash); security data, deleted with the session." },
  app_event: { decision: "include", exportKey: "analyticsEvents", note: "own product-analytics events (whitelisted props only)" },
  app_event_daily: { decision: "exclude", reason: "Platform-wide daily counts with no user id." },
  assistant_conversation: { decision: "include", exportKey: "assistantConversations" },
  assistant_message: { decision: "include", exportKey: "assistantConversations[].messages" },
  assistant_pending_action: { decision: "include", exportKey: "assistantPendingActions", note: "only those of the visible conversations" },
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
  // The operator's internal ids and error text are not the user's data.
  subscription_invoice_job: { decision: "include", exportKey: "subscriptionInvoiceJobs", omit: ["issuerUserId", "invoiceId", "lastError"] },
  recurring_invoice_template: { decision: "include", exportKey: "recurringInvoiceTemplates" },
  recurring_invoice_run: { decision: "include", exportKey: "recurringInvoiceRuns" },
  ops_alert: { decision: "exclude", reason: "Operator alert dedupe, not user data." },
  rate_limit_bucket: { decision: "exclude", reason: "Technical counters, not user data." },
};

/**
 * Column snapshot of every INCLUDED table: each column a person reviewed and
 * decided on (exported unless listed in that table's `omit`). The guard test
 * fails when a table gains (or loses) a column that is not listed here, so a
 * new column is never exported silently: add it here, and to `omit` if it is
 * a secret.
 */
export const ACCOUNT_EXPORT_REVIEWED_COLUMNS: Record<string, readonly string[]> = {
  webshop_connection: ["id", "userId", "platform", "name", "shopUrl", "apiKeyId", "status", "settings", "pluginVersion", "lastSeenAt", "lastSeenMode", "lastOrderAt", "lastAuthFailureAt", "createdAt", "updatedAt"],
  webshop_order_link: ["id", "connectionId", "userId", "externalOrderId", "externalOrderNumber", "invoiceId", "state", "reasons", "orderSnapshot", "orderTotal", "currency", "paidAt", "refundState", "refundPayload", "lastError", "claimedAt", "createdAt", "updatedAt"],
  api_key: ["id", "userId", "name", "publicKey", "secretHash", "scopes", "enabled", "lastUsedAt", "createdAt", "updatedAt"],
  assistant_action: ["id", "conversationId", "userId", "actorId", "tool", "level", "input", "outcome", "result", "pendingActionId", "createdAt"],
  assistant_attachment: ["id", "userId", "conversationId", "mime", "size", "sha256", "dataUri", "createdAt", "expiresAt", "consumedAt"],
  assistant_conversation: ["id", "userId", "actorId", "title", "titleSource", "createdAt", "updatedAt", "expiresAt"],
  assistant_message: ["id", "conversationId", "role", "content", "toolCalls", "promptTokens", "completionTokens", "ui", "createdAt"],
  assistant_pending_action: ["id", "conversationId", "userId", "tool", "input", "contentHash", "status", "expiresAt", "createdAt", "resolvedAt"],
  assistant_usage: ["id", "userId", "tokens", "kind", "createdAt"],
  bank_match: ["id", "userId", "transactionId", "invoiceId", "confidence", "score", "decision", "decidedByUserId", "decidedAt", "appliedAmount", "appliedCurrency", "kind", "reasons", "matcherVersion", "prevInvoiceStatus", "prevPaidAmount", "prevPaidAt", "prevPaymentMethod", "undoneAt", "undoneByUserId", "createdAt"],
  online_payment_account: ["id", "userId", "provider", "externalAccountId", "secret", "chargesEnabled", "detailsSubmitted", "enabled", "createdAt", "updatedAt"],
  online_payment: ["id", "userId", "invoiceId", "provider", "externalAccountId", "externalId", "amount", "currency", "status", "paidAt", "createdAt", "updatedAt"],
  bank_match_event: ["id", "userId", "transactionId", "matchId", "invoiceId", "action", "actor", "actorUserId", "detail", "createdAt"],
  bank_statement_import: ["id", "userId", "format", "bank", "fileName", "totalCount", "newCount", "duplicateCount", "createdAt"],
  bank_transaction: ["id", "userId", "importId", "source", "dedupeKey", "bookingDate", "valueDate", "amount", "ownAccount", "currency", "counterpartyName", "counterpartyAccount", "remittanceUnstructured", "remittanceStructured", "bankRef", "endToEndId", "status", "ignoreReason", "ignoredAt", "ignoredByUserId", "unallocatedAmount", "hint", "createdAt"],
  client: ["id", "userId", "name", "email", "taxNumber", "euVatNumber", "address", "city", "zipCode", "country", "partyType", "dedupeKey", "createdAt", "updatedAt"],
  company: ["id", "userId", "name", "taxNumber", "euVatNumber", "address", "city", "zipCode", "country", "bankAccount", "logoUrl", "invoiceEmailTo", "invoiceEmailCc", "navTechnicalUser", "navTechnicalPassword", "navXmlSignKey", "navXmlChangeKey", "navEnvironment", "navReceiptSoftwareId", "vatExempt", "taxMode", "vatRegime", "hipaMode", "invoicePrefix", "defaultPaymentMethod", "defaultPaymentTermDays", "defaultCurrency", "defaultLanguage", "defaultVatRate", "defaultNote", "defaultComposerView", "createdAt", "updatedAt"],
  document_sequence: ["userId", "docType", "year", "lastNumber", "updatedAt"],
  email_template: ["id", "userId", "type", "subject", "bodyHtml", "bodyText", "createdAt", "updatedAt"],
  incoming_invoice: ["id", "userId", "navInvoiceId", "supplierName", "supplierTaxNumber", "invoiceNumber", "issueDate", "dueDate", "totalAmount", "currency", "status", "rawPayload", "createdAt", "updatedAt"],
  invoice: ["id", "userId", "companyId", "clientId", "invoiceNumber", "documentType", "clientName", "clientTaxNumber", "clientZipCode", "clientCity", "clientAddress", "clientCountry", "clientEuVatNumber", "issueDate", "dueDate", "fulfillmentDate", "status", "currency", "exchangeRate", "notes", "paymentLink", "payToken", "paymentMethod", "language", "paidAt", "paidAmount", "originalInvoiceId", "modifiesInvoiceId", "modificationIndex", "convertedFromInvoiceId", "pdfTemplateSnapshot", "issuedAt", "createdAt", "updatedAt"],
  invoice_line_item: ["id", "invoiceId", "description", "quantity", "unitPrice", "unit", "vatRate", "vatCategory", "vatExemptionReason", "comment", "advanceInvoiceId", "advanceInvoiceNumber", "advancePaymentDate", "advanceExchangeRate", "sortOrder", "createdAt", "updatedAt"],
  invoice_pdf_template: ["id", "userId", "titleText", "accentColor", "showCompanyBlock", "showBankDetails", "showClientTaxNumber", "footerText", "notesLabel", "fontScale", "layout", "fontStyle", "logoMode", "logoSize", "logoPosition", "createdAt", "updatedAt"],
  nav_receipt_submission: ["id", "userId", "companyId", "reportDate", "status", "attemptCount", "transactionId", "receiptCount", "cancelledCount", "startReceiptNumber", "endReceiptNumber", "vatBreakdown", "errorMessage", "submittedAt", "createdAt", "updatedAt"],
  nav_submission: ["id", "invoiceId", "status", "mode", "transactionId", "errorMessage", "messages", "checkedAt", "submittedAt", "createdAt", "updatedAt", "reportedCurrency", "reportedExchangeRate", "reportedVatHuf", "readbackStatus", "readbackDiff", "readbackAt"],
  notification: ["id", "userId", "type", "title", "body", "href", "referenceKey", "read", "createdAt", "updatedAt"],
  app_event: ["id", "name", "userId", "accountId", "actorId", "entityId", "platform", "props", "createdAt"],
  partner_search_audit: ["id", "viewerUserId", "action", "query", "source", "targetTaxBase", "resultCounts", "createdAt"],
  payment_reminder_schedule: ["id", "userId", "invoiceId", "intervalDays", "maxReminders", "remindersSent", "lastSentAt", "enabled", "createdAt", "updatedAt"],
  product: ["id", "userId", "name", "description", "unitPrice", "vatRate", "currency", "unit", "createdAt", "updatedAt"],
  receipt: ["id", "userId", "companyId", "receiptNumber", "clientName", "totalAmount", "currency", "paymentMethod", "language", "qrToken", "navSubmitted", "issuedAt", "stornoOfReceiptId", "cancelledAt", "cancelledByReceiptId", "createdAt", "updatedAt"],
  receipt_line_item: ["id", "receiptId", "description", "quantity", "unitPrice", "vatRate", "unit", "vatCategory", "sortOrder", "createdAt", "updatedAt"],
  subscription: ["id", "userId", "stripeCustomerId", "stripeSubscriptionId", "plan", "interval", "status", "currentPeriodEnd", "cancelAtPeriodEnd", "pastDueSince", "createdAt", "updatedAt"],
  subscription_invoice_job: ["id", "userId", "stripeInvoiceId", "amountPaid", "currency", "status", "createdAt", "issuerUserId", "invoiceId", "lastError", "attempts", "updatedAt", "issuedAt"],
  recurring_invoice_template: ["id", "userId", "companyId", "clientId", "clientName", "sourceInvoiceId", "documentType", "currency", "language", "paymentMethod", "paymentTermDays", "notes", "lineItems", "netTotal", "grossTotal", "frequency", "startDate", "endDate", "maxOccurrences", "occurrencesCreated", "nextRunDate", "status", "pausedReason", "lastRunAt", "createdAt", "updatedAt"],
  recurring_invoice_run: ["id", "templateId", "userId", "periodDate", "status", "invoiceId", "createdAt"],
  user: ["id", "name", "email", "emailVerified", "image", "role", "signupRole", "closedAt", "retentionUntil", "aiConsentAt", "termsAcceptedAt", "analyticsOptOutAt", "kind", "createdAt", "updatedAt"],
  workspace_access: ["id", "accountUserId", "granteeUserId", "role", "invitedByUserId", "createdAt"],
  workspace_invite: ["id", "accountUserId", "email", "role", "tokenHash", "invitedByUserId", "expiresAt", "acceptedAt", "revokedAt", "createdAt"],
};
