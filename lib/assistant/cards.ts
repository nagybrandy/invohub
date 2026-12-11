// lib/assistant/cards.ts
// UI cards the SERVER attaches to a reply (built by tools from resolved data,
// never by the model). Shared by the API and the chat panel; no DB imports.
export type DraftCardData = {
  type: "draft";
  id: string;
  documentType: "invoice" | "proforma" | "advance";
  clientName: string;
  currency: string;
  gross: number;
  dueDate: string;
  lineCount: number;
};

export type ChoiceOption = { id: string; label: string; detail?: string };

export type ChoiceCardData = {
  type: "choice";
  kind: "partner" | "product";
  options: ChoiceOption[];
};

export type ConfirmAction =
  | "issue"
  | "send"
  | "storno"
  | "paid"
  | "receipt"
  | "look"
  | "logo"
  | "logoRemove"
  | "settings"
  | "partner"
  | "emailTemplate";

export type FieldValue = string | number | boolean | null;

/** One changed field, old -> new. `field` is a stable code the client translates. */
export type FieldChange = { field: string; from: FieldValue; to: FieldValue };

/**
 * Why a change is high-risk. Each code maps to a warning line on the card
 * (`assistant.risk.<code>`) and turns the card to the danger style.
 */
export type RiskCode =
  | "bankAccount"
  | "taxSettings"
  | "numbering"
  | "companyIdentity"
  | "navMode"
  | "complianceLook"
  | "clientTaxNumberHidden"
  | "notificationsOff";

/**
 * "Do you really want this?" card for an action the assistant only PREPARED.
 * `pendingId` refers to a server-side assistant_pending_action; only the
 * user's click on the card (POST /api/assistant/confirm) runs it.
 */
export type ConfirmCardData = {
  type: "confirm";
  pendingId: string;
  action: ConfirmAction;
  expiresAt: string;
  summary: {
    documentType?: string;
    /** Invoice number; absent for a draft that gets its number on issue. */
    number?: string;
    clientName?: string;
    gross?: number;
    currency?: string;
    dueDate?: string;
    recipients?: string[];
    paidAmount?: number;
    paidAt?: string;
    paymentMethod?: string;
    /** Receipt items the card executes. */
    lines?: { description: string; quantity: number; unitPrice: number; vatRate: number }[];
    /** VAT rate of a total-only receipt (one gross amount). */
    vatRate?: number;
    /** Whether the existing flow will report this to NAV, and in which mode. Absent for settings cards. */
    willSubmitToNav?: boolean;
    navMode?: string;
    /** Old -> new for every changed field (settings, look, e-mail template). */
    changes?: FieldChange[];
    /** Read-only rows (a new partner). */
    fields?: { field: string; value: string }[];
    attachment?: { id: string; mime: string; size: number; svg: boolean };
    registry?: { status: "match" | "mismatch" | "unavailable"; officialName?: string };
    links?: string[];
    /** High-risk markers: warning lines + danger styling. */
    risks?: RiskCode[];
  };
};

export type LookSnapshot = {
  layout: string;
  accentColor: string;
  fontStyle: string;
  logoMode: string;
  logoSize: string;
  logoPosition: string;
  logoSource: "stored" | "attachment" | "none";
  attachmentId?: string;
};

export type LookPreviewCardData = {
  type: "lookPreview";
  before: LookSnapshot;
  after: LookSnapshot;
  changes: FieldChange[];
  /** The proposed fields, so "full preview" can render the sample PDF. Nothing is written. */
  proposed?: Record<string, unknown>;
};

/**
 * A form the client renders and posts DIRECTLY to the existing settings / auth
 * endpoints. The model only asks for it (request_secure_update) and never
 * sees what is typed.
 */
export type SecureFormKind = "nav_credentials" | "login_email" | "login_password";

export type SecureFormCardData = { type: "secureForm"; kind: SecureFormKind };

/** A deep link to a settings screen (refusals: API keys, account deletion ...). */
export type LinkCardData = { type: "link"; route: string; reason: string };

import type { TamActivityId } from "@/lib/invoices/vat-choices";

/** VAT choices of the assistant's invoice form. Rates are normal lines; the rest are special categories at 0%. */
export type VatCode = "27" | "18" | "5" | "0" | "AAM" | "TAM" | "FAD";

export type FormPartner =
  | { mode: "saved"; clientId: string; name: string; detail?: string }
  | {
      mode: "new";
      clientType: "private" | "company";
      name: string;
      taxNumber?: string;
      /** Foreign (EU) company: its community VAT number instead of a Hungarian tax number. */
      euVatNumber?: string;
      zipCode?: string;
      city?: string;
      address?: string;
      country?: string;
    }
  | { mode: "candidates"; options: ChoiceOption[] }
  | { mode: "empty" };

export type InvoiceFormLine = {
  description: string;
  quantity: number | null;
  unit: string;
  unitPrice: number | null;
  vat: VatCode | null;
  /** TAM lines: the exempt activity, which picks the Áfa tv. reference printed on the invoice. */
  tamActivity?: TamActivityId;
};

export type InvoiceFormValues = {
  partner: FormPartner;
  lineItems: InvoiceFormLine[];
  issueDate: string;
  dueDate: string;
  paymentMethod: "transfer" | "cash" | "card" | "other";
  currency: string;
};

export type InvoiceFormOptions = { vat: VatCode[]; vatLocked?: "AAM"; currencies: string[]; units: string[] };

/**
 * A form the SERVER builds from a tool's own state (never model-authored). The
 * values are prefill only; nothing counts until the user submits (POST /api/assistant/form).
 */
export type InvoiceFormCardData = {
  type: "form";
  kind: "invoiceDraft";
  /** Server uuid; the submit is idempotent on it. */
  formId: string;
  mode: "create" | "update";
  draftId?: string;
  documentType: "invoice" | "proforma" | "advance";
  values: InvoiceFormValues;
  /** Field paths to mark / focus first. */
  missing: string[];
  options: InvoiceFormOptions;
  /** "fallback" = no account default, 8 days was written in: the card shows the Settings hint. */
  dueDateSource: "user" | "account" | "fallback";
};

/** The values of the partner form: a NEW partner (same field rules as the invoice form's new buyer). */
export type PartnerFormValues = {
  clientType: "private" | "company";
  name: string;
  taxNumber?: string;
  /** Foreign (EU) company: its community VAT number instead of a Hungarian tax number. */
  euVatNumber?: string;
  zipCode?: string;
  city?: string;
  address?: string;
  country?: string;
  email?: string;
};

/**
 * The form create_partner shows when facts are missing. Submitting it only
 * PREPARES the usual confirm card; nothing is created until the user confirms that.
 */
export type PartnerFormCardData = {
  type: "form";
  kind: "partner";
  formId: string;
  values: PartnerFormValues;
  /** Field paths to mark / focus first. */
  missing: string[];
};

/** One row of the receipt form. `unitPrice` is NET (like create_receipt's lineItems); `vatRate` one of lib/invoices/vat.ts VAT_RATES. */
export type ReceiptFormLine = {
  description: string;
  quantity: number | null;
  unit: string;
  unitPrice: number | null;
  vatRate: number | null;
};

/** The values of the receipt form: either item lines (net prices + a VAT rate each) or ONE gross total. */
export type ReceiptFormValues = {
  mode: "lines" | "total";
  lineItems: ReceiptFormLine[];
  /** Gross total ("total" mode). */
  totalAmount: number | null;
  /**
   * VAT rate of the gross total ("total" mode). Present only when the company is
   * VAT-registered (not AAM): the NAV daily receipt report needs the rate of every
   * amount. Absent for an AAM company (its receipts are "Alanyi adómentes").
   */
  vatRate?: number | null;
  paymentMethod: "transfer" | "cash" | "card" | "other";
  currency: string;
  /** Optional buyer name printed on the receipt. */
  clientName?: string;
};

/**
 * The form create_receipt shows when it has neither a total nor items. Submitting it only
 * PREPARES the usual confirm card; nothing is issued until the user confirms that.
 */
export type ReceiptFormCardData = {
  type: "form";
  kind: "receipt";
  formId: string;
  values: ReceiptFormValues;
  /** Field paths to mark / focus first. */
  missing: string[];
  options: { currencies: string[] };
};

/** Server-built form cards, discriminated by `kind`. */
export type FormCardData = InvoiceFormCardData | PartnerFormCardData | ReceiptFormCardData;

/** One row of the invoice-list result card (server-built from list_invoices). */
export type InvoiceListRow = {
  id: string;
  /** Null for a draft (it gets its number on issue). */
  number: string | null;
  documentType: string;
  clientName: string;
  dueDate: string;
  gross: number;
  currency: string;
  status: string;
};

/** Result card for list_invoices: up to 8 rows plus the total match count. */
export type InvoiceListCardData = { type: "invoiceList"; rows: InvoiceListRow[]; total: number };

/** Result card for unpaid_summary. Amounts in `currency` (HUF). */
export type UnpaidSummaryCardData = {
  type: "unpaidSummary";
  outstanding: number;
  overdue: number;
  overdueCount: number;
  oldestOverdueDays: number;
  currency: string;
};

/** Result card for get_invoice: one invoice of the account (no free-text notes). */
export type InvoiceCardData = {
  type: "invoice";
  id: string;
  /** Null for a draft (it gets its number on issue). */
  number: string | null;
  documentType: string;
  clientName: string;
  issueDate: string;
  dueDate: string;
  gross: number;
  paidAmount: number;
  currency: string;
  status: string;
  /** Up to INVOICE_CARD_LINES line descriptions. */
  lines: string[];
  /** All line items, so the card can say "+N more". */
  lineCount: number;
};

/** Result cards: at most one of each type per turn (run.ts keeps the last). */
export const RESULT_CARD_TYPES = new Set(["invoiceList", "unpaidSummary", "invoice"]);

export type AssistantCard =
  | DraftCardData
  | ChoiceCardData
  | ConfirmCardData
  | LookPreviewCardData
  | SecureFormCardData
  | LinkCardData
  | FormCardData
  | InvoiceListCardData
  | UnpaidSummaryCardData
  | InvoiceCardData;

const CARD_TYPES = new Set(["draft", "choice", "confirm", "lookPreview", "secureForm", "link", "form", "invoiceList", "unpaidSummary", "invoice"]);

/** Narrow check used when lifting `card` out of a tool result. */
export function isAssistantCard(value: unknown): value is AssistantCard {
  const t = (value as { type?: unknown } | null)?.type;
  return typeof t === "string" && CARD_TYPES.has(t);
}
