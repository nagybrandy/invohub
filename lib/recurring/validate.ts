// lib/recurring/validate.ts
// Input validation for the recurring-invoice routes. Pure; error codes are
// stable strings the UI (PR 2) maps to recurring.errors.* translations.
import { isDocumentLanguage } from "@/lib/companies/billing-settings";
import type { Invoice, PaymentMethod } from "@/lib/invoices/types";
import { FREQUENCIES, type Frequency, type ScheduleRule } from "@/lib/recurring/schedule";

export type RecurringErrorCode =
  | "invalidBody"
  | "invalidFrequency"
  | "invalidStartDate"
  | "startInPast"
  | "invalidEndDate"
  | "endBeforeStart"
  | "invalidMaxOccurrences"
  | "endAndCount"
  | "invalidPaymentTerm"
  | "invalidPaymentMethod"
  | "invalidLanguage"
  | "invalidStatus"
  | "notesTooLong"
  | "sourceNotAllowed"
  | "partnerRequired";

export type Validated<T> = { ok: true; value: T } | { ok: false; code: RecurringErrorCode };

const PAYMENT_METHODS: readonly PaymentMethod[] = ["transfer", "cash", "card", "other"];
/** Cap on the free-text notes (the composer has no tighter limit). */
export const MAX_NOTES_LENGTH = 2000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isFrequency(value: unknown): value is Frequency {
  return typeof value === "string" && (FREQUENCIES as readonly string[]).includes(value);
}

/** A source may be a normal, non-cancelled document with lines and a linked partner. */
export function validateSourceInvoice(source: Invoice): RecurringErrorCode | null {
  if (source.documentType !== "invoice") return "sourceNotAllowed";
  if (source.status === "cancelled") return "sourceNotAllowed";
  if (source.lineItems.length === 0) return "sourceNotAllowed";
  if (!source.clientId) return "partnerRequired";
  return null;
}

/** End date XOR count, end >= start, valid dates. */
export function validateSchedule(rule: ScheduleRule): RecurringErrorCode | null {
  if (!isFrequency(rule.frequency)) return "invalidFrequency";
  if (!isValidIsoDate(rule.startDate)) return "invalidStartDate";
  if (rule.endDate != null && !isValidIsoDate(rule.endDate)) return "invalidEndDate";
  if (rule.maxOccurrences != null && (!Number.isInteger(rule.maxOccurrences) || rule.maxOccurrences < 1)) {
    return "invalidMaxOccurrences";
  }
  if (rule.endDate != null && rule.maxOccurrences != null) return "endAndCount";
  if (rule.endDate != null && rule.endDate < rule.startDate) return "endBeforeStart";
  return null;
}

export type CreateInput = {
  sourceInvoiceId: string;
  frequency: Frequency;
  startDate?: string;
  endDate: string | null;
  maxOccurrences: number | null;
  paymentTermDays?: number;
  paymentMethod?: PaymentMethod;
};

function isObject(body: unknown): body is Record<string, unknown> {
  return typeof body === "object" && body !== null && !Array.isArray(body);
}

function paymentTerm(raw: unknown): Validated<number | undefined> {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > 365) return { ok: false, code: "invalidPaymentTerm" };
  return { ok: true, value: raw };
}

export function parseCreateInput(body: unknown, today: string): Validated<CreateInput> {
  if (!isObject(body)) return { ok: false, code: "invalidBody" };
  if (typeof body.sourceInvoiceId !== "string" || !body.sourceInvoiceId.trim()) return { ok: false, code: "invalidBody" };
  if (!isFrequency(body.frequency)) return { ok: false, code: "invalidFrequency" };
  const startDate = body.startDate ?? undefined;
  if (startDate !== undefined) {
    if (!isValidIsoDate(startDate)) return { ok: false, code: "invalidStartDate" };
    if (startDate < today) return { ok: false, code: "startInPast" };
  }
  const endDate = (body.endDate ?? null) as string | null;
  const maxOccurrences = (body.maxOccurrences ?? null) as number | null;
  const term = paymentTerm(body.paymentTermDays);
  if (!term.ok) return term;
  if (body.paymentMethod != null && !(PAYMENT_METHODS as readonly unknown[]).includes(body.paymentMethod)) {
    return { ok: false, code: "invalidPaymentMethod" };
  }
  const scheduleError = validateSchedule({
    frequency: body.frequency,
    startDate: (startDate as string | undefined) ?? today,
    endDate,
    maxOccurrences,
  });
  if (scheduleError) return { ok: false, code: scheduleError };
  return {
    ok: true,
    value: {
      sourceInvoiceId: body.sourceInvoiceId.trim(),
      frequency: body.frequency,
      startDate: startDate as string | undefined,
      endDate,
      maxOccurrences,
      paymentTermDays: term.value,
      paymentMethod: (body.paymentMethod ?? undefined) as PaymentMethod | undefined,
    },
  };
}

export type UpdateInput = {
  frequency?: Frequency;
  startDate?: string;
  endDate?: string | null;
  maxOccurrences?: number | null;
  paymentTermDays?: number;
  paymentMethod?: PaymentMethod | null;
  language?: string | null;
  notes?: string | null;
  status?: "paused" | "active";
  sourceInvoiceId?: string;
};

export function parseUpdateInput(body: unknown): Validated<UpdateInput> {
  if (!isObject(body)) return { ok: false, code: "invalidBody" };
  const out: UpdateInput = {};
  if ("frequency" in body) {
    if (!isFrequency(body.frequency)) return { ok: false, code: "invalidFrequency" };
    out.frequency = body.frequency;
  }
  if ("startDate" in body) {
    if (!isValidIsoDate(body.startDate)) return { ok: false, code: "invalidStartDate" };
    out.startDate = body.startDate;
  }
  if ("endDate" in body) {
    if (body.endDate !== null && !isValidIsoDate(body.endDate)) return { ok: false, code: "invalidEndDate" };
    out.endDate = body.endDate as string | null;
  }
  if ("maxOccurrences" in body) {
    const v = body.maxOccurrences;
    if (v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < 1)) return { ok: false, code: "invalidMaxOccurrences" };
    out.maxOccurrences = v as number | null;
  }
  if ("paymentTermDays" in body) {
    const term = paymentTerm(body.paymentTermDays);
    if (!term.ok || term.value === undefined) return { ok: false, code: "invalidPaymentTerm" };
    out.paymentTermDays = term.value;
  }
  if ("paymentMethod" in body) {
    if (body.paymentMethod !== null && !(PAYMENT_METHODS as readonly unknown[]).includes(body.paymentMethod)) {
      return { ok: false, code: "invalidPaymentMethod" };
    }
    out.paymentMethod = body.paymentMethod as PaymentMethod | null;
  }
  if ("language" in body) {
    if (body.language !== null && !isDocumentLanguage(body.language)) return { ok: false, code: "invalidLanguage" };
    out.language = body.language as string | null;
  }
  if ("notes" in body) {
    if (body.notes !== null && typeof body.notes !== "string") return { ok: false, code: "invalidBody" };
    if (typeof body.notes === "string" && body.notes.length > MAX_NOTES_LENGTH) return { ok: false, code: "notesTooLong" };
    out.notes = body.notes as string | null;
  }
  if ("status" in body) {
    if (body.status !== "paused" && body.status !== "active") return { ok: false, code: "invalidStatus" };
    out.status = body.status;
  }
  if ("sourceInvoiceId" in body) {
    if (typeof body.sourceInvoiceId !== "string" || !body.sourceInvoiceId.trim()) return { ok: false, code: "invalidBody" };
    out.sourceInvoiceId = body.sourceInvoiceId.trim();
  }
  return { ok: true, value: out };
}

export type MissedInput = { periodDates: string[]; action: "create" | "dismiss" };

/** Body of POST /api/invoices/recurring/[id]/missed: 1-24 unique ISO dates and an action. */
export function parseMissedInput(body: unknown): { ok: true; value: MissedInput } | { ok: false; code: "invalid_input" } {
  const bad = { ok: false, code: "invalid_input" } as const;
  if (!isObject(body)) return bad;
  if (body.action !== "create" && body.action !== "dismiss") return bad;
  const dates = body.periodDates;
  if (!Array.isArray(dates) || dates.length < 1 || dates.length > 24) return bad;
  if (!dates.every(isValidIsoDate)) return bad;
  if (new Set(dates).size !== dates.length) return bad;
  return { ok: true, value: { periodDates: [...dates], action: body.action } };
}
