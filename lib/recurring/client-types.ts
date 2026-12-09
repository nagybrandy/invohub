// lib/recurring/client-types.ts
// What /api/invoices/recurring returns, as the UI sees it (JSON: no Date objects,
// numerics as strings). No server imports, so components can use it freely.
export type RecurringStatus = "active" | "paused" | "finished";

export type RecurringTemplate = {
  id: string;
  companyId: string | null;
  clientId: string | null;
  clientName: string;
  sourceInvoiceId: string | null;
  documentType: string;
  currency: string;
  language: string | null;
  paymentMethod: string | null;
  paymentTermDays: number;
  notes: string | null;
  lineItems: { description: string; quantity: number; unitPrice: number; vatRate: number }[];
  netTotal: string;
  grossTotal: string;
  frequency: "monthly" | "quarterly" | "yearly";
  startDate: string;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrencesCreated: number;
  nextRunDate: string | null;
  status: RecurringStatus;
  pausedReason: "user" | "partner_missing" | null;
  lastRunAt: string | null;
  /** period_date of the `missed` runs, ascending. */
  missedPeriods: string[];
};

export type CreateRecurringInput = {
  sourceInvoiceId: string;
  frequency: RecurringTemplate["frequency"];
  startDate?: string;
  endDate?: string | null;
  maxOccurrences?: number | null;
};

export type UpdateRecurringInput = Partial<{
  frequency: RecurringTemplate["frequency"];
  startDate: string;
  endDate: string | null;
  maxOccurrences: number | null;
}>;

export type MissedAction = "create" | "dismiss";

export type MissedResolution = {
  created: { periodDate: string; invoiceId: string }[];
  dismissed: string[];
  alreadyHandled: string[];
  template: RecurringTemplate;
};
