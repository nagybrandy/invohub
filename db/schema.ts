// db/schema.ts
// Drizzle schema: Better Auth tables + InvoHub business domain.
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").notNull().default("entrepreneur"),
  // What the user picked at signup ("entrepreneur" | "accountant"), clamped
  // server-side (lib/auth-signup-role.ts) before it ever reaches `role`.
  // Informational only — never itself an authorization check.
  signupRole: text("signup_role").notNull().default("entrepreneur"),
  /**
   * Account closure (lib/account/closure.ts). The user row is NEVER hard
   * deleted while issued invoices must be retained (Áfa tv. 179. §, Art.
   * 78. § / 202. §, Számv. tv. 169. § (2) — see
   * docs/decisions/2026-09-22-invoice-retention-on-account-deletion.md).
   * Closure revokes login and anonymizes personal data; `closedAt` marks it.
   * Nullable/additive: null = active account.
   */
  closedAt: timestamp("closed_at"),
  /**
   * End of the retention window for this closed account's retained
   * documents (31 Dec of the 8th year after the latest issued document /
   * closure year). Informational until a purge job exists (TODO in the ADR).
   */
  retentionUntil: timestamp("retention_until"),
  /**
   * When this person agreed that the AI assistant may send their messages,
   * attachments and the account data it reads to the external AI provider
   * (App Store guideline 5.1.2(i), GDPR transparency). Null = not agreed:
   * every assistant route that reaches the model answers 403
   * ai_consent_required. Nullable/additive. lib/assistant/consent.ts.
   */
  aiConsentAt: timestamp("ai_consent_at"),
  /** When the person accepted the ÁSZF at signup (server time). Null for accounts created before the checkbox. */
  termsAcceptedAt: timestamp("terms_accepted_at"),
  /**
   * Set by an admin when the person objected (GDPR 21) to product analytics,
   * by e-mail. lib/analytics/track.ts then stores their events without any
   * id. Nullable/additive. Plan docs/plans/2026-12-09-analytics-and-admin-activity.md.
   */
  analyticsOptOutAt: timestamp("analytics_opt_out_at"),
  /**
   * "person" = someone who signs in; "workspace" = a billing account created
   * under a person (own company, numbering, partners, invoices — every table
   * is keyed by user id, so a workspace is a user row that cannot sign in: it
   * has no credential `account`). Access to it is granted through
   * workspace_access. Additive, default "person".
   */
  kind: text("kind").notNull().default("person"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const company = pgTable(
  "company",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    taxNumber: text("tax_number"),
    euVatNumber: text("eu_vat_number"),
    address: text("address"),
    city: text("city"),
    zipCode: text("zip_code"),
    country: text("country").default("HU"),
    bankAccount: text("bank_account"),
    logoUrl: text("logo_url"),
    invoiceEmailTo: text("invoice_email_to"),
    invoiceEmailCc: text("invoice_email_cc"),
    navTechnicalUser: text("nav_technical_user"),
    // navTechnicalPassword, navXmlSignKey, navXmlChangeKey are always
    // written AES-256-GCM encrypted (gcm2:<keyId>:iv:tag:ct, see
    // lib/nav/credentials.ts); saving is refused without NAV_CREDENTIALS_KEY.
    // Legacy plaintext / gcm1 rows are still readable and are rewritten by
    // scripts/reencrypt-nav-secrets.mjs. They are only decrypted right before
    // a NAV request is signed — never in the Company read model.
    navTechnicalPassword: text("nav_technical_password"),
    navXmlSignKey: text("nav_xml_sign_key"),
    navXmlChangeKey: text("nav_xml_change_key"),
    navEnvironment: text("nav_environment").default("demo"),
    navReceiptSoftwareId: text("nav_receipt_software_id"),
    /** Alanyi adómentes (VAT-exempt sole trader) — new invoices default every line to AAM/0% VAT. */
    vatExempt: boolean("vat_exempt").notNull().default(false),
    // --- Tax profile (settings the owner states about the business; used as
    // defaults/labels only — see lib/companies/billing-settings.ts) ---
    /** kata | atalanyado | vszja | tao | kiva */
    taxMode: text("tax_mode"),
    /** aam | monthly | quarterly | yearly */
    vatRegime: text("vat_regime"),
    /** banded | general (helyi iparűzési adó) */
    hipaMode: text("hipa_mode"),
    // --- Invoice-number series + invoicing defaults ---
    /** Prefix of the invoice number series, e.g. "DC" -> DC-2026-00018 (invoice-type documents). */
    invoicePrefix: text("invoice_prefix"),
    defaultPaymentMethod: text("default_payment_method"),
    defaultPaymentTermDays: integer("default_payment_term_days"),
    defaultCurrency: text("default_currency"),
    /** hu | en | de | fr | es */
    defaultLanguage: text("default_language"),
    defaultVatRate: integer("default_vat_rate"),
    defaultNote: text("default_note"),
    /** pdf | table — the invoice composer view (null = pdf). */
    defaultComposerView: text("default_composer_view"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("company_user_id_idx").on(table.userId)]
);

export const client = pgTable(
  "client",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    taxNumber: text("tax_number"),
    euVatNumber: text("eu_vat_number"),
    address: text("address"),
    city: text("city"),
    zipCode: text("zip_code"),
    country: text("country"),
    // "company" | "private_person" — drives NAV customerVatStatus (a natural
    // person who is not a VAT subject is PRIVATE_PERSON, whose name/address
    // must NOT be reported). Nullable: legacy rows fall back to inference
    // from the tax data (see lib/nav/customer.ts).
    partyType: text("party_type"),
    // Auto-save dedupe key (lib/clients/dedupe.ts): tax:<törzsszám> | eu:<vat> |
    // na:<name>|<address>. Nullable, NOT unique — existing accounts may hold
    // duplicates; filled by scripts/backfill-client-dedupe-keys.mjs.
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("client_user_id_idx").on(table.userId),
    index("client_user_dedupe_key_idx").on(table.userId, table.dedupeKey),
    index("client_tax_number_idx").on(table.taxNumber),
  ]
);

export const product = pgTable(
  "product",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    vatRate: integer("vat_rate").notNull().default(27),
    currency: text("currency").notNull().default("EUR"),
    unit: text("unit"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("product_user_id_idx").on(table.userId)]
);

export const invoice = pgTable(
  "invoice",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: text("company_id").references(() => company.id, {
      onDelete: "set null",
    }),
    clientId: text("client_id").references(() => client.id, {
      onDelete: "set null",
    }),
    /**
     * Empty string until the document is finalized (any status other than
     * "draft"): numbers are assigned atomically from document_sequence so a
     * duplicated or still-editing draft never reserves/burns a number.
     */
    invoiceNumber: text("invoice_number").notNull().default(""),
    /** Drives the numbering prefix (INV-/DBK-/ELO-) and NAV document kind. */
    documentType: text("document_type").notNull().default("invoice"),
    clientName: text("client_name").notNull(),
    clientTaxNumber: text("client_tax_number"),
    /**
     * Buyer address SNAPSHOT as of issuance (Áfa tv. 169. § e) requires the
     * buyer's name AND address on the document itself) — captured from the
     * composer/v1 payload at save time, never re-derived from the linked
     * client, which may move afterwards. Nullable/additive: older invoices
     * saved before this column existed have none, so PDF/preview generation
     * falls back to the linked client row for those (see
     * lib/invoices/build-pdf-context.ts).
     */
    clientZipCode: text("client_zip_code"),
    clientCity: text("client_city"),
    clientAddress: text("client_address"),
    clientCountry: text("client_country"),
    clientEuVatNumber: text("client_eu_vat_number"),
    issueDate: text("issue_date").notNull(),
    dueDate: text("due_date").notNull(),
    /**
     * Teljesítés dátuma (ISO YYYY-MM-DD) — Áfa tv. 169. § performance date and
     * NAV <invoiceDeliveryDate>. Nullable: legacy rows kept it inside notes as a
     * "Teljesítés: …" line (see lib/invoices/fulfillment-date.ts), and rows with
     * neither fall back to issueDate at read time.
     */
    fulfillmentDate: text("fulfillment_date"),
    status: text("status").notNull().default("draft"),
    currency: text("currency").notNull().default("HUF"),
    /** Manual HUF exchange rate for non-HUF invoices (MNB rate fetch is a follow-up). */
    exchangeRate: numeric("exchange_rate", { precision: 12, scale: 6 }),
    notes: text("notes"),
    paymentLink: text("payment_link"),
    /**
     * Unguessable token of the invoice's public online-payment page
     * (/pay?token=...). Null until the issuer first asks for a pay link.
     * See lib/payments/online/.
     */
    payToken: text("pay_token"),
    /** transfer | cash | card | other — real column; older rows kept it inside notes. */
    paymentMethod: text("payment_method"),
    /** Document language of the PDF/e-mail: hu | en | de | fr | es (null = Hungarian). */
    language: text("language"),
    paidAt: timestamp("paid_at"),
    paidAmount: numeric("paid_amount", { precision: 12, scale: 2 }),
    /** Set on a storno document; the ORIGINAL invoice also flips to status "cancelled". */
    originalInvoiceId: text("original_invoice_id").references(
      (): AnyPgColumn => invoice.id,
      { onDelete: "set null" }
    ),
    /** Set on a helyesbítő (correction) document pointing back at what it modifies. */
    modifiesInvoiceId: text("modifies_invoice_id").references(
      (): AnyPgColumn => invoice.id,
      { onDelete: "set null" }
    ),
    /** 1-based count of corrections issued against the same original invoice. */
    modificationIndex: integer("modification_index"),
    /** Set on a számla created from a díjbekérő; points back at the proforma. */
    convertedFromInvoiceId: text("converted_from_invoice_id").references(
      (): AnyPgColumn => invoice.id,
      { onDelete: "set null" }
    ),
    /**
     * PDF appearance (invoice_pdf_template fields) SNAPSHOT as of issuance —
     * written once, in the transaction that assigns the invoice number, so
     * changing the template later never restyles a document already sent.
     * Never written by mapInvoiceToDb, so later saves can't clear it. NULL on
     * drafts and on invoices issued before this column existed; those render
     * with the live template, which upsertPdfTemplate freezes onto them just
     * before it changes (lib/invoices/pdf-template/service.ts).
     */
    pdfTemplateSnapshot: jsonb("pdf_template_snapshot"),
    /**
     * Server-side moment the document was issued (numbered/finalized). The
     * plan limit counts by this, never by the client-chosen issueDate.
     * Nullable: rows issued before billing existed fall back to createdAt.
     */
    issuedAt: timestamp("issued_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("invoice_user_id_idx").on(table.userId),
    index("invoice_status_idx").on(table.status),
    index("invoice_issue_date_idx").on(table.issueDate),
    index("invoice_original_invoice_id_idx").on(table.originalInvoiceId),
    index("invoice_modifies_invoice_id_idx").on(table.modifiesInvoiceId),
    index("invoice_converted_from_invoice_id_idx").on(table.convertedFromInvoiceId),
    // Partial unique index: blank invoiceNumber (unfinalized drafts) never collides.
    uniqueIndex("invoice_pay_token_idx").on(table.payToken),
    uniqueIndex("invoice_user_number_unique_idx")
      .on(table.userId, table.invoiceNumber)
      .where(sql`${table.invoiceNumber} <> ''`),
    // Partial unique index: at most one *live* (non-cancelled) invoice may
    // point at a given díjbekérő as its conversion source. A cancelled
    // conversion (stornó'd) doesn't count, so a re-convert after storno is
    // allowed — this is the DB-level backstop for the check-then-act race
    // in app/api/invoices/[id]/convert+api.ts (F1).
    uniqueIndex("invoice_converted_from_live_unique_idx")
      .on(table.userId, table.convertedFromInvoiceId)
      .where(
        sql`${table.convertedFromInvoiceId} IS NOT NULL AND ${table.status} <> 'cancelled'`
      ),
  ]
);

export const invoiceLineItem = pgTable(
  "invoice_line_item",
  {
    id: text("id").primaryKey(),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoice.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 4 })
      .notNull()
      .default("1"),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    /** Unit of measure (db/óra/nap/…) — nullable/additive, shown next to quantity on PDF/HTML. */
    unit: text("unit"),
    vatRate: integer("vat_rate").notNull().default(27),
    /** normal | AAM | TAM | KBAET | AHK | FAD | ATK — NAV VAT exemption/reverse-charge case. */
    vatCategory: text("vat_category").notNull().default("normal"),
    /** Human-readable exemption/reverse-charge reason shown on the PDF; auto-filled from vatCategory when unset. */
    vatExemptionReason: text("vat_exemption_reason"),
    /** Per-line remark ("megjegyzés") shown under the description on the PDF; not sent to NAV. */
    comment: text("comment"),
    /**
     * Végszámla deduction link — all four nullable/additive. Set on a line of
     * a final invoice that deducts an előlegszámla: the deducted advance, and
     * a snapshot of its number / payment date / own HUF rate (NAV
     * advanceOriginalInvoice / advancePaymentDate / advanceExchangeRate), so
     * the issued document never depends on a later read of the advance. The
     * advance invoice row itself is never touched. "set null" so removing an
     * (unissued) advance can never be blocked by, or cascade into, a final
     * invoice.
     */
    advanceInvoiceId: text("advance_invoice_id").references(() => invoice.id, {
      onDelete: "set null",
    }),
    advanceInvoiceNumber: text("advance_invoice_number"),
    advancePaymentDate: text("advance_payment_date"),
    advanceExchangeRate: numeric("advance_exchange_rate", { precision: 12, scale: 6 }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("invoice_line_item_invoice_id_idx").on(table.invoiceId),
    index("invoice_line_item_advance_invoice_id_idx").on(table.advanceInvoiceId),
  ]
);

export const documentSequence = pgTable(
  "document_sequence",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** invoice | proforma | advance — storno/modify documents share the "invoice" bucket. */
    docType: text("doc_type").notNull(),
    year: integer("year").notNull(),
    lastNumber: integer("last_number").notNull().default(0),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.docType, table.year] }),
  ]
);

export const navSubmission = pgTable(
  "nav_submission",
  {
    id: text("id").primaryKey(),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoice.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    // NAV mode used at submission time: "demo" | "test" | "production".
    mode: text("mode").notNull().default("demo"),
    transactionId: text("transaction_id"),
    errorMessage: text("error_message"),
    // JSON-stringified string[] of the latest technical/business validation
    // messages from queryTransactionStatus (status timeline).
    messages: text("messages"),
    checkedAt: timestamp("checked_at"),
    submittedAt: timestamp("submitted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    // Audit trail of what this submission actually reported to NAV — added
    // retroactively (see lib/nav/reported-rate.ts); NULL on every row
    // written before this migration, which is itself the signal a
    // pre-this-slice submission's rate can't be proven either way.
    /** Invoice currency as reported to NAV in this submission. */
    reportedCurrency: text("reported_currency"),
    /** <exchangeRate> as actually emitted in this submission's XML. */
    reportedExchangeRate: numeric("reported_exchange_rate", { precision: 12, scale: 6 }),
    /** Summed per-line HUF VAT as actually reported (…HUF elements). */
    reportedVatHuf: numeric("reported_vat_huf", { precision: 14, scale: 2 }),
    // queryInvoiceData read-back (lib/nav/readback-run.ts): NULL until a DONE
    // submission has been read back. "match" | "mismatch" | "not_found".
    readbackStatus: text("readback_status"),
    // JSON-stringified NavReadbackDiffEntry[] — only set for "mismatch".
    readbackDiff: text("readback_diff"),
    readbackAt: timestamp("readback_at"),
  },
  (table) => [index("nav_submission_invoice_id_idx").on(table.invoiceId)]
);

export const invoicePdfTemplate = pgTable(
  "invoice_pdf_template",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    titleText: text("title_text").notNull().default("INVOICE"),
    accentColor: text("accent_color").notNull().default("#4f46e5"),
    showCompanyBlock: boolean("show_company_block").notNull().default(true),
    showBankDetails: boolean("show_bank_details").notNull().default(true),
    showClientTaxNumber: boolean("show_client_tax_number").notNull().default(true),
    footerText: text("footer_text").default("Thank you for your business."),
    notesLabel: text("notes_label").notNull().default("Notes"),
    fontScale: text("font_scale").notNull().default("medium"),
    // Paper redesign (2026-11). 'legacy' is read-only (it only draws invoices
    // issued before the redesign): new rows default to Letisztult ('clean') and
    // a stored 'legacy' row is read as 'clean' for drafts and new invoices
    // (lib/invoices/pdf-template/defaults.ts resolveLiveTemplate).
    layout: text("layout").notNull().default("clean"),
    fontStyle: text("font_style").notNull().default("invohub"),
    logoMode: text("logo_mode").notNull().default("monogram"),
    logoSize: text("logo_size").notNull().default("M"),
    logoPosition: text("logo_position").notNull().default("left"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("invoice_pdf_template_user_id_idx").on(table.userId)]
);

export const emailTemplate = pgTable(
  "email_template",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    subject: text("subject").notNull(),
    bodyHtml: text("body_html").notNull(),
    bodyText: text("body_text"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("email_template_user_id_idx").on(table.userId),
    index("email_template_type_idx").on(table.type),
  ]
);

export const paymentReminderSchedule = pgTable(
  "payment_reminder_schedule",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id").references(() => invoice.id, {
      onDelete: "cascade",
    }),
    intervalDays: integer("interval_days").notNull().default(7),
    maxReminders: integer("max_reminders").notNull().default(3),
    remindersSent: integer("reminders_sent").notNull().default(0),
    lastSentAt: timestamp("last_sent_at"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("payment_reminder_user_id_idx").on(table.userId),
    index("payment_reminder_invoice_id_idx").on(table.invoiceId),
  ]
);

export const incomingInvoice = pgTable(
  "incoming_invoice",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    navInvoiceId: text("nav_invoice_id"),
    supplierName: text("supplier_name").notNull(),
    supplierTaxNumber: text("supplier_tax_number"),
    invoiceNumber: text("invoice_number").notNull(),
    issueDate: text("issue_date").notNull(),
    dueDate: text("due_date"),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    currency: text("currency").notNull().default("HUF"),
    status: text("status").notNull().default("received"),
    rawPayload: text("raw_payload"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("incoming_invoice_user_id_idx").on(table.userId),
    index("incoming_invoice_issue_date_idx").on(table.issueDate),
  ]
);

export const receipt = pgTable(
  "receipt",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: text("company_id").references(() => company.id, {
      onDelete: "set null",
    }),
    receiptNumber: text("receipt_number").notNull(),
    clientName: text("client_name"),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    currency: text("currency").notNull().default("HUF"),
    paymentMethod: text("payment_method").default("cash"),
    /** Document language: hu | en | de | fr | es (null = Hungarian). */
    language: text("language"),
    qrToken: text("qr_token").notNull().unique(),
    navSubmitted: boolean("nav_submitted").notNull().default(false),
    /** Set on a sztornó receipt: id of the receipt it cancels. */
    stornoOfReceiptId: text("storno_of_receipt_id"),
    /** Set on a cancelled receipt: when it was cancelled. */
    cancelledAt: timestamp("cancelled_at"),
    /** Set on a cancelled receipt: id of the sztornó receipt that cancels it. */
    cancelledByReceiptId: text("cancelled_by_receipt_id"),
    issuedAt: timestamp("issued_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("receipt_user_id_idx").on(table.userId),
    index("receipt_issued_at_idx").on(table.issuedAt),
    // A receipt can be cancelled only once: at most one sztornó per original.
    uniqueIndex("receipt_storno_of_receipt_id_uidx").on(table.stornoOfReceiptId),
  ]
);

export const receiptLineItem = pgTable(
  "receipt_line_item",
  {
    id: text("id").primaryKey(),
    receiptId: text("receipt_id")
      .notNull()
      .references(() => receipt.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 4 })
      .notNull()
      .default("1"),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    vatRate: integer("vat_rate").notNull().default(27),
    unit: text("unit").default("db"),
    /** "TAM" (tárgyi adómentes, reported to NAV as "Egyéb"); null = plain rate line. */
    vatCategory: text("vat_category"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("receipt_line_item_receipt_id_idx").on(table.receiptId)]
);

export const navReceiptSubmission = pgTable(
  "nav_receipt_submission",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: text("company_id").references(() => company.id, {
      onDelete: "set null",
    }),
    reportDate: text("report_date").notNull(),
    status: text("status").notNull().default("pending"),
    // Number of submission attempts made for this row (retry-in-place
    // increments it instead of inserting a new row for the same
    // companyId/reportDate — see lib/nav-receipt/daily-report-run.ts).
    // Existing rows default to 0, which reads correctly as "never
    // retried by the new code path".
    attemptCount: integer("attempt_count").notNull().default(0),
    transactionId: text("transaction_id"),
    receiptCount: integer("receipt_count").notNull().default(0),
    cancelledCount: integer("cancelled_count").notNull().default(0),
    startReceiptNumber: text("start_receipt_number"),
    endReceiptNumber: text("end_receipt_number"),
    vatBreakdown: text("vat_breakdown"),
    errorMessage: text("error_message"),
    submittedAt: timestamp("submitted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("nav_receipt_sub_user_id_idx").on(table.userId),
    index("nav_receipt_sub_date_idx").on(table.reportDate),
    index("nav_receipt_sub_status_idx").on(table.status),
    // Not a UNIQUE constraint — the manual submit route and (on the
    // unmerged slice/e-nyugta-nav-receipt-api) blocked non-HUF
    // currency-group rows legitimately write more than one row per
    // (company, date). The idempotency guarantee is enforced in
    // lib/nav-receipt/daily-report-run.ts and proven by its tests; this
    // index just keeps that lookup cheap.
    index("nav_receipt_sub_company_date_idx").on(table.companyId, table.reportDate),
  ]
);

export const notification = pgTable(
  "notification",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    referenceKey: text("reference_key"),
    read: boolean("read").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("notification_user_id_idx").on(table.userId),
    index("notification_read_idx").on(table.read),
    index("notification_reference_key_idx").on(table.referenceKey),
  ]
);

export const apiKey = pgTable(
  "api_key",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    publicKey: text("public_key").notNull().unique(),
    secretHash: text("secret_hash").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    // NULL = legacy full-access key; non-null = restricted (lib/api-keys/scopes.ts).
    scopes: text("scopes").array(),
    lastUsedAt: timestamp("last_used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("api_key_user_id_idx").on(table.userId),
    index("api_key_public_key_idx").on(table.publicKey),
  ]
);

/** A connected webshop (W1). One API key <-> one connection; resolved from the key, never the payload. Shopify connections (W5) have no API key: resolved from the HMAC-verified shop domain. */
export const webshopConnection = pgTable(
  "webshop_connection",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    name: text("name").notNull(),
    shopUrl: text("shop_url").notNull(),
    apiKeyId: text("api_key_id").references(() => apiKey.id, { onDelete: "set null" }),
    status: text("status").notNull().default("pending"), // pending | active | disabled
    settings: jsonb("settings").notNull().default({}),
    pluginVersion: text("plugin_version"),
    lastSeenAt: timestamp("last_seen_at"),
    lastSeenMode: text("last_seen_mode"),
    lastOrderAt: timestamp("last_order_at"),
    lastAuthFailureAt: timestamp("last_auth_failure_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("webshop_connection_user_id_idx").on(t.userId),
    uniqueIndex("webshop_connection_api_key_id_uq").on(t.apiKeyId),
    // Shopify (W5): one live connection per myshopify.com shop across all accounts.
    uniqueIndex("webshop_connection_shopify_shop_uq")
      .on(t.shopUrl)
      .where(sql`${t.platform} = 'shopify' AND ${t.status} <> 'disabled'`),
  ]
);

/** One row per received webshop order; the unique index is the permanent idempotency key. */
export const webshopOrderLink = pgTable(
  "webshop_order_link",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => webshopConnection.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    externalOrderId: text("external_order_id").notNull(),
    externalOrderNumber: text("external_order_number"),
    invoiceId: text("invoice_id").references(() => invoice.id, { onDelete: "set null" }),
    state: text("state").notNull(), // processing | finalized | draft | discarded
    reasons: jsonb("reasons").notNull().default([]),
    // Buyer PII. TODO(owner/privacy): null this 90 days after finalized/discarded.
    orderSnapshot: jsonb("order_snapshot"),
    orderTotal: numeric("order_total"),
    currency: text("currency"),
    paidAt: timestamp("paid_at"),
    refundState: text("refund_state").notNull().default("none"),
    refundPayload: jsonb("refund_payload"),
    // Last post-draft failure (finalize/markPaid/...); set so a retry resumes from invoice_id.
    lastError: text("last_error"),
    claimedAt: timestamp("claimed_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("webshop_order_link_connection_order_uq").on(t.connectionId, t.externalOrderId),
    index("webshop_order_link_user_state_idx").on(t.userId, t.state),
    index("webshop_order_link_invoice_id_idx").on(t.invoiceId),
  ]
);

/**
 * A shop refund/cancel notice that arrived before the order itself reached
 * InvoHub. Applied (as `orderRefunded`, forcing a draft) when the order's draft
 * is created, then deleted. Additive table; one row per (connection, order, refund id).
 */
export const webshopPendingRefund = pgTable(
  "webshop_pending_refund",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => webshopConnection.id, { onDelete: "cascade" }),
    externalOrderId: text("external_order_id").notNull(),
    refundId: text("refund_id").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("webshop_pending_refund_uq").on(t.connectionId, t.externalOrderId, t.refundId),
  ]
);

/**
 * Idempotency-Key replay store for the state-creating v1 endpoints (create,
 * finalize, storno, modify, convert, send — see lib/api/idempotency.ts). A
 * row is scoped to (userId, key); the same pair with a matching
 * requestHash replays responseStatus/responseBody, a mismatching hash is a
 * 422, and a row older than 24h is treated as expired (lib/api/idempotency.ts
 * deletes it before recording a fresh attempt).
 */
export const idempotencyKey = pgTable(
  "idempotency_key",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    // Both null while the first request holding this key is still running
    // (claimed, not yet completed) — see lib/api/idempotency.ts.
    responseStatus: integer("response_status"),
    responseBody: text("response_body"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idempotency_key_user_key_unique_idx").on(table.userId, table.key),
    index("idempotency_key_created_at_idx").on(table.createdAt),
  ]
);

/**
 * Cached MNB (Magyar Nemzeti Bank) official HUF exchange rates — see
 * lib/exchange-rates/mnb.ts (SOAP fetch/parse) and lib/exchange-rates/
 * service.ts (cache-first lookup with the "latest published on or before
 * date" rule). Not user-scoped: the same official rate applies to every
 * user, so there's exactly one row per (currency, rate_date). A past date's
 * rate never changes once published, so a row is cached forever; a missing
 * row is never a cached "not found" — it just means we haven't fetched (or
 * MNB hasn't published) that day yet, so the next lookup tries again.
 */
export const exchangeRate = pgTable(
  "exchange_rate",
  {
    id: text("id").primaryKey(),
    /** ISO 4217 code, e.g. "EUR" — HUF itself is never stored (always rate 1). */
    currency: text("currency").notNull(),
    /** The MNB-published day this rate is for (YYYY-MM-DD), not necessarily the requested date. */
    rateDate: text("rate_date").notNull(),
    /** HUF per 1 unit of `currency` — already normalized by the MNB `unit` attribute (e.g. JPY/100). */
    rate: numeric("rate", { precision: 14, scale: 6 }).notNull(),
    source: text("source").notNull().default("MNB"),
    fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("exchange_rate_currency_date_unique_idx").on(table.currency, table.rateDate),
  ]
);

/**
 * Phase 2 bank statement import (docs/plans/2026-12-04-bank-integration.md).
 * One row per uploaded statement file (camt.053 / bank CSV).
 */
export const bankStatementImport = pgTable(
  "bank_statement_import",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "camt053" | "csv" */
    format: text("format").notNull(),
    /** Bank id for CSV imports (otp, revolut, ...); null for camt.053. */
    bank: text("bank"),
    fileName: text("file_name"),
    /** Transactions parsed / newly stored / skipped as duplicates. */
    totalCount: integer("total_count").notNull().default(0),
    newCount: integer("new_count").notNull().default(0),
    duplicateCount: integer("duplicate_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bank_statement_import_user_idx").on(table.userId)]
);

/**
 * A normalized statement line. `dedupeKey` is the bank's own ref or a content
 * hash (lib/bank-import/dedupe.ts); unique per user so re-importing the same
 * file inserts nothing. `source` leaves room for provider-synced rows later.
 */
export const bankTransaction = pgTable(
  "bank_transaction",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    importId: text("import_id").references(() => bankStatementImport.id, {
      onDelete: "set null",
    }),
    /** "file" | "provider" */
    source: text("source").notNull().default("file"),
    dedupeKey: text("dedupe_key").notNull(),
    bookingDate: text("booking_date").notNull(),
    valueDate: text("value_date"),
    /** Signed decimal; credits positive. */
    amount: numeric("amount", { precision: 18, scale: 5 }).notNull(),
    /** The user's own account (IBAN/BBAN) the line belongs to; "" when unknown. */
    ownAccount: text("own_account").notNull().default(""),
    currency: text("currency").notNull(),
    counterpartyName: text("counterparty_name"),
    counterpartyAccount: text("counterparty_account"),
    remittanceUnstructured: text("remittance_unstructured"),
    remittanceStructured: text("remittance_structured"),
    bankRef: text("bank_ref"),
    endToEndId: text("end_to_end_id"),
    /** unmatched | needs_review | auto_confirmed | confirmed | ignored */
    status: text("status").notNull().default("unmatched"),
    /** "debit" | "user" when status = ignored */
    ignoreReason: text("ignore_reason"),
    ignoredAt: timestamp("ignored_at"),
    ignoredByUserId: text("ignored_by_user_id"),
    /** Part of a credit not applied to any invoice (overpayment). */
    unallocatedAmount: numeric("unallocated_amount", { precision: 14, scale: 2 }),
    /** referencesProforma | referencesCancelled */
    hint: text("hint"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("bank_transaction_user_status_idx").on(table.userId, table.status),
    index("bank_transaction_user_idx").on(table.userId),
    index("bank_transaction_import_idx").on(table.importId),
    uniqueIndex("bank_transaction_user_dedupe_unique_idx").on(
      table.userId,
      table.ownAccount,
      table.dedupeKey
    ),
  ]
);

/**
 * Candidate/decision linking a bank transaction to an invoice. Uncertain
 * matches stay "pending" until a human decides; only exact, unambiguous
 * matches may be auto-confirmed (decision "auto", decidedByUserId null).
 */
export const bankMatch = pgTable(
  "bank_match",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => bankTransaction.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoice.id, { onDelete: "cascade" }),
    /** "exact" | "high" | "medium" | "low" (lib/bank-matching) */
    confidence: text("confidence").notNull(),
    score: integer("score").notNull().default(0),
    /** "pending" | "confirmed" | "rejected" | "auto" */
    decision: text("decision").notNull().default("pending"),
    decidedByUserId: text("decided_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at"),
    /** Amount applied to the invoice (invoice currency). */
    appliedAmount: numeric("applied_amount", { precision: 14, scale: 2 }),
    appliedCurrency: text("applied_currency"),
    /** full | partial | overpayment | split */
    kind: text("kind"),
    /** JSON array of match reasons. */
    reasons: text("reasons"),
    matcherVersion: text("matcher_version"),
    /** Invoice state BEFORE this match was applied (for exact undo). */
    prevInvoiceStatus: text("prev_invoice_status"),
    prevPaidAmount: numeric("prev_paid_amount", { precision: 14, scale: 2 }),
    prevPaidAt: timestamp("prev_paid_at"),
    prevPaymentMethod: text("prev_payment_method"),
    undoneAt: timestamp("undone_at"),
    undoneByUserId: text("undone_by_user_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("bank_match_user_idx").on(table.userId),
    uniqueIndex("bank_match_transaction_invoice_unique_idx").on(
      table.transactionId,
      table.invoiceId
    ),
  ]
);

/**
 * Append-only audit trail for bank matching. Application code only ever
 * INSERTs into this table — never UPDATE or DELETE.
 */
export const bankMatchEvent = pgTable(
  "bank_match_event",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Deliberately NO foreign key to bank_transaction: audit events must survive
    // the deletion of a transaction. They still vanish with the user (cascade
    // above) for account erasure.
    transactionId: text("transaction_id").notNull(),
    matchId: text("match_id"),
    invoiceId: text("invoice_id"),
    /** imported | auto_confirmed | confirmed | rejected | ignored | restored | undone */
    action: text("action").notNull(),
    /** system | user */
    actor: text("actor").notNull(),
    actorUserId: text("actor_user_id"),
    /** JSON: amounts, reasons, gate inputs. */
    detail: text("detail"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("bank_match_event_tx_idx").on(table.userId, table.transactionId)]
);

/**
 * Recurring invoice template (docs/plans/2026-12-06-recurring-invoices.md).
 * A schedule + a snapshot of the lines; the cron turns each due period into a
 * DRAFT invoice. `userId` is the billing account, exactly as on `invoice`.
 */
export const recurringInvoiceTemplate = pgTable(
  "recurring_invoice_template",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: text("company_id").references(() => company.id, { onDelete: "set null" }),
    clientId: text("client_id").references(() => client.id, { onDelete: "set null" }),
    /** Snapshot for the list and for the "partner missing" case. */
    clientName: text("client_name").notNull(),
    /** Provenance only. */
    sourceInvoiceId: text("source_invoice_id").references(() => invoice.id, { onDelete: "set null" }),
    documentType: text("document_type").notNull().default("invoice"),
    currency: text("currency").notNull().default("HUF"),
    language: text("language"),
    paymentMethod: text("payment_method"),
    paymentTermDays: integer("payment_term_days").notNull().default(8),
    notes: text("notes"),
    /** Array of {description, quantity, unitPrice, unit, vatRate, vatCategory, vatExemptionReason, comment, sortOrder} - no ids. */
    lineItems: jsonb("line_items").notNull(),
    netTotal: numeric("net_total", { precision: 12, scale: 2 }).notNull(),
    grossTotal: numeric("gross_total", { precision: 12, scale: 2 }).notNull(),
    /** monthly | quarterly | yearly */
    frequency: text("frequency").notNull(),
    /** YYYY-MM-DD (Europe/Budapest), the schedule anchor. */
    startDate: text("start_date").notNull(),
    /** Inclusive; mutually exclusive with maxOccurrences (enforced in lib/recurring/validate.ts). */
    endDate: text("end_date"),
    maxOccurrences: integer("max_occurrences"),
    /** Drafts actually created. */
    occurrencesCreated: integer("occurrences_created").notNull().default(0),
    /** YYYY-MM-DD; null once finished. */
    nextRunDate: text("next_run_date"),
    /** active | paused | finished */
    status: text("status").notNull().default("active"),
    /** user | partner_missing */
    pausedReason: text("paused_reason"),
    lastRunAt: timestamp("last_run_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("recurring_template_user_idx").on(table.userId),
    index("recurring_template_due_idx").on(table.status, table.nextRunDate),
  ]
);

/**
 * One row per (template, period): the idempotency key that guarantees a
 * period never yields two drafts. `templateId` is SET NULL on template delete
 * and `invoiceId` is kept, so a generated draft keeps its recurring origin
 * (PR 2's issue guard looks drafts up here by invoice_id). Postgres treats
 * NULLs as distinct in a unique index, so orphaned rows never collide.
 */
export const recurringInvoiceRun = pgTable(
  "recurring_invoice_run",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id").references(() => recurringInvoiceTemplate.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The scheduled occurrence date, YYYY-MM-DD. */
    periodDate: text("period_date").notNull(),
    /** created | skipped (the user dismissed it) | missed (the cron did not run on it; waits for the user's decision) */
    status: text("status").notNull(),
    invoiceId: text("invoice_id").references(() => invoice.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("recurring_run_template_period_unique_idx").on(table.templateId, table.periodDate),
    index("recurring_run_invoice_idx").on(table.invoiceId),
  ]
);

export const schema = {
  user,
  session,
  account,
  verification,
  company,
  client,
  product,
  invoice,
  invoiceLineItem,
  recurringInvoiceTemplate,
  recurringInvoiceRun,
  documentSequence,
  navSubmission,
  invoicePdfTemplate,
  emailTemplate,
  paymentReminderSchedule,
  incomingInvoice,
  receipt,
  receiptLineItem,
  navReceiptSubmission,
  notification,
  apiKey,
  idempotencyKey,
  exchangeRate,
  bankStatementImport,
  bankTransaction,
  bankMatch,
  bankMatchEvent,
};

/**
 * Who may work in which billing account (a person's own account or a
 * workspace). The account's own person needs no row; every other person does.
 * role: owner | admin | accountant | viewer — see lib/workspaces/permissions.ts.
 */
export const workspaceAccess = pgTable(
  "workspace_access",
  {
    id: text("id").primaryKey(),
    accountUserId: text("account_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    granteeUserId: text("grantee_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    invitedByUserId: text("invited_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("workspace_access_account_grantee_idx").on(table.accountUserId, table.granteeUserId),
    index("workspace_access_grantee_idx").on(table.granteeUserId),
  ]
);

/**
 * A pending invitation to a billing account, e.g. an accountant invited by
 * e-mail. Only a SHA-256 of the token is stored; the token itself travels in
 * the e-mailed link.
 */
export const workspaceInvite = pgTable(
  "workspace_invite",
  {
    id: text("id").primaryKey(),
    accountUserId: text("account_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: text("invited_by_user_id").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at").notNull(),
    acceptedAt: timestamp("accepted_at"),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("workspace_invite_account_idx").on(table.accountUserId)]
);

/**
 * Shared cache of company data already fetched from NAV queryTaxpayer
 * (production only — test-environment answers are fictional and never stored).
 * Public registry data keyed by the 8-digit törzsszám, so the next lookup of
 * the same adószám by anyone skips the NAV round trip. See
 * lib/company/directory.ts.
 */
export const companyDirectory = pgTable(
  "company_directory",
  {
  taxNumberBase: text("tax_number_base").primaryKey(),
  /** Full 8-1-2 adószám when NAV reported the VAT/county codes, else the 8 digits. */
  taxNumber: text("tax_number").notNull(),
  name: text("name").notNull(),
  zipCode: text("zip_code"),
  city: text("city"),
  address: text("address"),
  country: text("country").notNull().default("HU"),
  /**
   * NAV queryTaxpayer `incorporation`: ORGANIZATION | SELF_EMPLOYED | TAXABLE_PERSON.
   * Null = unknown (rows cached before this column). Name search returns
   * ORGANIZATION rows only (spec 2026-12-05 §4.3.6).
   */
  incorporation: text("incorporation"),
  fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
  },
  (table) => [index("company_directory_incorporation_name_idx").on(table.incorporation, table.name)]
);
/**
 * C3 opt-out list for the shared company_directory: a törzsszám here is never
 * cached, imported or offered by name search (lib/company/exclusions.ts).
 * Added by an admin on the company's request (adatkezelés contact).
 */
export const companyDirectoryExclusion = pgTable("company_directory_exclusion", {
  taxNumberBase: text("tax_number_base").primaryKey(),
  /** The admin user id that recorded the request; no fk, the record outlives the admin account. */
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
/**
 * C1 backfill memory (lib/company/backfill.ts): a partner törzsszám the daily
 * NAV sweep already asked about that is NOT a cacheable organisation (sole
 * proprietor, private taxable person, or unknown to NAV). Holds no name or
 * address, only the public 8-digit törzsszám and the outcome, so the sweep
 * does not spend its daily cap asking again within the directory TTL.
 */
export const companyDirectoryBackfillCheck = pgTable("company_directory_backfill_check", {
  taxNumberBase: text("tax_number_base").primaryKey(),
  /** "not_organisation" | "invalid" */
  outcome: text("outcome").notNull(),
  checkedAt: timestamp("checked_at").notNull().defaultNow(),
});
/**
 * Every server-side partner search / resolve (lib/partners/audit.ts). Also the
 * limit of record for the per-account rate limit: the in-memory limiter is
 * per serverless instance, this count is not. No IP / user agent stored.
 */
export const partnerSearchAudit = pgTable(
  "partner_search_audit",
  {
    id: text("id").primaryKey(),
    viewerUserId: text("viewer_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "search" | "resolve" | "rate_limited" */
    action: text("action").notNull(),
    /** Normalized, truncated to 64 chars; null for resolve. */
    query: text("query"),
    /** Resolve only. */
    source: text("source"),
    /** Resolve only: the public 8-digit törzsszám, never an account id. */
    targetTaxBase: text("target_tax_base"),
    /** JSON, e.g. {"directory":2,"nav":1}. */
    resultCounts: text("result_counts"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("partner_search_audit_viewer_action_created_idx").on(table.viewerUserId, table.action, table.createdAt)]
);

// ---------------------------------------------------------------------------
// AI assistant (docs/plans/2026-12-03-ai-assistant-and-company-data.md).
// Additive only. `userId` is always the ACTIVE BILLING ACCOUNT the assistant
// ran in (session.user.id after requireSession), never a model-supplied value.
// ---------------------------------------------------------------------------

export const assistantConversation = pgTable(
  "assistant_conversation",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The person who actually typed (differs from userId when working in another billing account). */
    actorId: text("actor_id"),
    title: text("title"),
    /** "auto" (derived from the first message) or "user" (manual rename; never overwritten). */
    titleSource: text("title_source").notNull().default("auto"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    /** Null for chats the user keeps until they delete them (current behaviour). Legacy rows may still carry a date. */
    expiresAt: timestamp("expires_at"),
  },
  (table) => [index("assistant_conversation_user_idx").on(table.userId, table.updatedAt)],
);

export const assistantMessage = pgTable(
  "assistant_message",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => assistantConversation.id, { onDelete: "cascade" }),
    /** "user" | "assistant" | "tool" */
    role: text("role").notNull(),
    content: text("content").notNull().default(""),
    /** Tool calls requested by the model on an assistant message (jsonb), if any. */
    toolCalls: jsonb("tool_calls"),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    /** What the client needs to redraw an assistant turn: { cards?, toolsUsed?, sources?, disclaimer? }. Never replayed to the model. */
    ui: jsonb("ui"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("assistant_message_conversation_idx").on(table.conversationId, table.createdAt)],
);

/**
 * Irreversible actions the assistant PREPARED and a human must click to run
 * (slice 3). The table exists from slice 1 so the schema lands once; nothing
 * writes to it yet.
 */
export const assistantPendingAction = pgTable(
  "assistant_pending_action",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => assistantConversation.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    input: jsonb("input").notNull(),
    /** Hash of the exact content the user was shown; a mismatch at confirm time forces re-confirmation. */
    contentHash: text("content_hash").notNull(),
    /** "pending" | "confirmed" | "cancelled" | "expired" */
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => [index("assistant_pending_action_user_idx").on(table.userId, table.status)],
);

/**
 * Token ledger for the daily assistant budget: one row per turn, never deleted when a chat is
 * deleted (otherwise deleting a chat would reset the budget). Holds no message text.
 */
export const assistantUsage = pgTable(
  "assistant_usage",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tokens: integer("tokens").notNull(),
    /**
     * "message" = a turn the person typed (counts toward the plan's monthly AI
     * messages); "event" = an automatic continue after a confirm card (does not).
     * Nullable/additive: older rows are NULL and count as messages.
     */
    kind: text("kind"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("assistant_usage_user_idx").on(table.userId, table.createdAt)],
);

/**
 * A logo file the user staged in the chat (POST /api/assistant/attachment),
 * waiting for the set_company_logo confirm card. Validated by the same
 * validator as the settings upload; lives 60 minutes, at most 500 KB, at most
 * 5 live per account. The model only ever sees id, mime and size, never the
 * bytes, the data URI or any file name.
 */
export const assistantAttachment = pgTable(
  "assistant_attachment",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").references(() => assistantConversation.id, { onDelete: "set null" }),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    dataUri: text("data_uri").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
    consumedAt: timestamp("consumed_at"),
  },
  (table) => [index("assistant_attachment_user_expires_idx").on(table.userId, table.expiresAt)],
);

/**
 * Admin second factor (lib/admin/step-up.ts): one row per Better Auth session
 * of a platform admin. Only the SHA-256 of the e-mailed code is stored.
 */
export const adminStepUp = pgTable("admin_step_up", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => session.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  codeHash: text("code_hash"),
  codeSentAt: timestamp("code_sent_at"),
  codeExpiresAt: timestamp("code_expires_at"),
  attempts: integer("attempts").notNull().default(0),
  verifiedUntil: timestamp("verified_until"),
});

/**
 * Product-analytics events (lib/analytics/track.ts, plan 2026-12-09). Props
 * are whitelisted enums/booleans/counts only (lib/analytics/events.ts): no
 * invoice content or personal data. Raw rows are kept 12 months
 * (lib/analytics/retention.ts). Deliberately no foreign keys: anonymous page
 * views have no user, and account closure nulls user_id instead of deleting.
 */
export const appEvent = pgTable(
  "app_event",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    userId: text("user_id"),
    accountId: text("account_id"),
    actorId: text("actor_id"),
    entityId: text("entity_id"),
    /** web | ios | android | server | cron | api */
    platform: text("platform"),
    props: jsonb("props"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("app_event_name_created_idx").on(table.name, table.createdAt),
    index("app_event_user_created_idx").on(table.userId, table.createdAt),
  ],
);

/** Daily counts per event name + platform; no user ids, kept indefinitely. */
export const appEventDaily = pgTable(
  "app_event_daily",
  {
    day: date("day").notNull(),
    name: text("name").notNull(),
    /** '' when the event had no platform. */
    platform: text("platform").notNull().default(""),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.name, table.platform] })],
);

/** Audit log: every tool call (name, validated input, result summary, who, when). */
export const assistantAction = pgTable(
  "assistant_action",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").references(() => assistantConversation.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    actorId: text("actor_id"),
    tool: text("tool").notNull(),
    /** "read" | "draft" | "write" | "confirm" */
    level: text("level").notNull(),
    input: jsonb("input"),
    /** "ok" | "error" | "invalid_input" */
    outcome: text("outcome").notNull(),
    result: jsonb("result"),
    /** Set when the action ran because a human confirmed an assistant_pending_action. */
    pendingActionId: text("pending_action_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("assistant_action_user_idx").on(table.userId, table.createdAt)],
);

/**
 * Stripe subscription of a billing account (one row per account; user.id is
 * the account, person or workspace). Written ONLY by the Stripe webhook and
 * the billing routes. No row = free plan. See lib/billing/.
 */
export const subscription = pgTable(
  "subscription",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    stripeSubscriptionId: text("stripe_subscription_id"),
    /** free | alap | pro | uzlet */
    plan: text("plan").notNull().default("free"),
    /** monthly | yearly */
    interval: text("interval"),
    /** Stripe status: active | trialing | past_due | canceled | unpaid | incomplete ... */
    status: text("status").notNull().default("incomplete"),
    currentPeriodEnd: timestamp("current_period_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** First failed payment of the current dunning round; starts the 7-day grace period. */
    pastDueSince: timestamp("past_due_since"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("subscription_user_id_idx").on(table.userId),
    uniqueIndex("subscription_stripe_customer_idx").on(table.stripeCustomerId),
    index("subscription_stripe_subscription_idx").on(table.stripeSubscriptionId),
  ]
);

/** Stripe webhook events already handled: makes the webhook idempotent. */
export const stripeEvent = pgTable("stripe_event", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  /** When the event was CLAIMED; a claim never completed within 5 minutes can be reclaimed. */
  processedAt: timestamp("processed_at").notNull().defaultNow(),
  /** Set once handling finished. Null = claimed but not (yet) processed. */
  completedAt: timestamp("completed_at"),
});

/**
 * Pending Hungarian invoices for subscription fees (one per paid Stripe
 * invoice). NOTHING is issued from these rows yet.
 * TODO(owner-decision + tax sign-off): operator company and tax handling.
 */
export const subscriptionInvoiceJob = pgTable(
  "subscription_invoice_job",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    stripeInvoiceId: text("stripe_invoice_id").notNull().unique(),
    amountPaid: integer("amount_paid").notNull(),
    currency: text("currency").notNull().default("huf"),
    /** pending | processing | issued | needs_review | failed | skipped (lib/billing/subscription-invoice.ts). */
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    /** The operator account that issues the invoice (SUBSCRIPTION_INVOICE_ISSUER_USER_ID at issue time). */
    issuerUserId: text("issuer_user_id"),
    /** The issued (or in-progress draft) invoice in the issuer's account — set as soon as the draft exists. */
    invoiceId: text("invoice_id"),
    /** Why the job is waiting (needs_review/failed/skipped reason code or error text). */
    lastError: text("last_error"),
    attempts: integer("attempts").notNull().default(0),
    updatedAt: timestamp("updated_at"),
    issuedAt: timestamp("issued_at"),
  },
  (table) => [index("subscription_invoice_job_user_idx").on(table.userId), index("subscription_invoice_job_status_idx").on(table.status)]
);

/**
 * One row per (cron, UTC day) for which an owner failure summary was already
 * claimed (lib/monitoring/cron-alert.ts) — the unique index is the dedupe.
 */
export const opsAlert = pgTable(
  "ops_alert",
  {
    id: text("id").primaryKey(),
    cron: text("cron").notNull(),
    /** UTC day, YYYY-MM-DD. */
    alertDay: text("alert_day").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [uniqueIndex("ops_alert_cron_day_idx").on(table.cron, table.alertDay)]
);

/**
 * Shared fixed-window rate-limit counters (lib/api/rate-limit-shared.ts).
 * One row per (key, window_start); the count is bumped by an atomic upsert.
 * Expired rows are removed opportunistically on the write path.
 */
export const rateLimitBucket = pgTable(
  "rate_limit_bucket",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("rate_limit_bucket_key_window_idx").on(table.key, table.windowStart),
    index("rate_limit_bucket_expires_idx").on(table.expiresAt),
  ]
);

/**
 * A self-serve request to close an account (feature-flagged OFF by default —
 * lib/account/deletion-flag.ts; proposal in
 * docs/decisions/2026-11-08-self-serve-account-deletion.md). A request is a
 * reversible intent: requested -> cancelled, or (future, not implemented)
 * -> completed once a separate closure job has run lib/account/closure.ts.
 * Kept after closure as the record of who asked and when. Rows are NOT
 * cascade-deleted with the user: ON DELETE NO ACTION, like the user row
 * itself, which is never hard-deleted. `reason` is optional free text.
 */
export const accountDeletionRequest = pgTable(
  "account_deletion_request",
  {
    id: text("id").primaryKey(),
    /** The signed-in person who asked. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    /** The billing account to close (today always the person's own account). */
    billingAccountId: text("billing_account_id")
      .notNull()
      .references(() => user.id),
    requestedAt: timestamp("requested_at").notNull().defaultNow(),
    /** End of the cancellable grace period. */
    scheduledFor: timestamp("scheduled_for").notNull(),
    /** requested | cancelled | completed */
    status: text("status").notNull().default("requested"),
    reason: text("reason"),
    cancelledAt: timestamp("cancelled_at"),
    completedAt: timestamp("completed_at"),
  },
  (table) => [
    index("account_deletion_request_user_idx").on(table.userId),
    // At most one open request per billing account.
    uniqueIndex("account_deletion_request_open_idx")
      .on(table.billingAccountId)
      .where(sql`${table.status} = 'requested'`),
  ]
);

/**
 * A user's own payment-provider account used to let THEIR customers pay
 * invoices online (Stripe Connect connected account, later Barion). The money
 * goes straight to this account; InvoHub never holds it. One row per
 * (user, provider). See lib/payments/online/.
 */
export const onlinePaymentAccount = pgTable(
  "online_payment_account",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** stripe | barion */
    provider: text("provider").notNull(),
    /** Stripe: connected account id (acct_...). Barion: the shop owner's Barion wallet e-mail (Payee). */
    externalAccountId: text("external_account_id").notNull(),
    /**
     * Barion only: the shop's secret POSKey, encrypted with
     * lib/payments/credentials.ts (AAD bound to user + provider). Never
     * returned by any API. Null for Stripe (the platform key is used there).
     */
    secret: text("secret"),
    /** Provider says the account can take card payments now. */
    chargesEnabled: boolean("charges_enabled").notNull().default(false),
    detailsSubmitted: boolean("details_submitted").notNull().default(false),
    /** The issuer switched online payment on (pay links in e-mails/PDFs). */
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("online_payment_account_user_provider_idx").on(table.userId, table.provider),
    uniqueIndex("online_payment_account_external_idx").on(table.provider, table.externalAccountId),
  ]
);

/**
 * One online checkout attempt for an invoice (a Stripe Checkout Session).
 * status: pending -> paid | expired. The webhook flips pending -> paid exactly
 * once and only then records the payment on the invoice.
 */
export const onlinePayment = pgTable(
  "online_payment",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoice.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    /** Connected account the session was created on. */
    externalAccountId: text("external_account_id").notNull(),
    /** Checkout Session id (cs_...). */
    externalId: text("external_id").notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull(),
    status: text("status").notNull().default("pending"),
    paidAt: timestamp("paid_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("online_payment_external_idx").on(table.provider, table.externalId),
    index("online_payment_invoice_idx").on(table.invoiceId),
  ]
);
