// app/api/invoices+api.ts
// Invoice list and create API.
import { isDocumentLanguage } from "@/lib/companies/billing-settings";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { autofillMissingExchangeRate } from "@/lib/invoices/exchange-rate-autofill";
import { PlanLimitReachedError, planLimitResponse } from "@/lib/billing/errors";
import {
  EuBuyerVatNumberMissingError,
  FulfillmentDateRequiredError,
  InvoiceAlreadyFinalizedError,
  LegacyVatCategoryError,
  VatChoiceNotAllowedError,
  vatChoiceErrorBody,
} from "@/lib/invoices/errors";
import { AdvanceDeductionError, advanceDeductionErrorResponse } from "@/lib/invoices/advance-guard";
import { requiresExchangeRate } from "@/lib/invoices/exchange-rate";
import { normalizeFulfillmentDateInput } from "@/lib/invoices/fulfillment-date";
import { createId } from "@/lib/id";
import { INVOICE_LIST_LIMIT, INVOICE_LIST_MAX_LIMIT } from "@/lib/invoices/constants";
import { normalizeInvoiceListFilters } from "@/lib/invoices/list-query";
import {
  CompanyProfileIncompleteError,
  findLiveConversionsForProformas,
  getInvoiceById,
  getInvoiceStats,
  listInvoices,
  upsertInvoice,
} from "@/lib/invoices/service";
import { hasBuyerAddress, requiresCompleteBuyerAddress, type Invoice } from "@/lib/invoices/types";
import { autoSubmitToNavOnFinalize } from "@/lib/nav/auto-submit";

/** Only a positive, finite rate on a non-HUF invoice is ever persisted. */
function normalizeExchangeRate(
  currency: Invoice["currency"],
  raw: unknown
): number | undefined {
  if (!requiresExchangeRate(currency)) return undefined;
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

/** A non-YYYY-MM-DD value (or one normalizeFulfillmentDateInput can't parse) is dropped, never persisted raw (AC10). */
function normalizeFulfillmentDate(raw: unknown): string | undefined {
  const normalized = normalizeFulfillmentDateInput(raw);
  return normalized ?? undefined;
}

function parseLimit(url: URL): number {
  const raw = url.searchParams.get("limit");
  if (!raw) return INVOICE_LIST_LIMIT;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return INVOICE_LIST_LIMIT;
  return Math.min(Math.max(1, parsed), INVOICE_LIST_MAX_LIMIT);
}

function parseOffset(url: URL): number {
  const raw = url.searchParams.get("offset");
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
}

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const url = new URL(request.url);
  const limit = parseLimit(url);
  const offset = parseOffset(url);
  const filters = normalizeInvoiceListFilters({
    status: url.searchParams.get("status"),
    search: url.searchParams.get("search"),
    needsExchangeRate: url.searchParams.get("needsExchangeRate"),
    month: url.searchParams.get("month"),
    navFailed: url.searchParams.get("navFailed"),
  });

  const [listResult, stats] = await Promise.all([
    listInvoices(session.user.id, { limit, offset, ...filters }),
    getInvoiceStats(session.user.id),
  ]);

  // Only the current page's díjbekérő rows — never a full-table scan — so
  // the list can show "Számlázva" / "Számla megnyitása" instead of the
  // convert action for one that already has a live invoice (AC12-17).
  const proformaIds = listResult.invoices
    .filter((inv) => inv.documentType === "proforma")
    .map((inv) => inv.id);
  const convertedProformaIds = await findLiveConversionsForProformas(
    session.user.id,
    proformaIds
  );

  return jsonResponse({
    invoices: listResult.invoices,
    total: listResult.total,
    limit: listResult.limit,
    offset: listResult.offset,
    stats,
    convertedProformaIds,
  });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const body = (await request.json()) as Partial<Invoice>;
  const now = new Date().toISOString();
  const currency = body.currency ?? "HUF";
  const issueDate = body.issueDate ?? now.slice(0, 10);
  const fulfillmentDate = normalizeFulfillmentDate(body.fulfillmentDate);
  // Server safety net (item 6): a non-HUF create with no (valid) manual
  // rate gets the official MNB rate instead of being left empty — same
  // fallback-to-undefined-on-failure as everywhere else this helper is used.
  const exchangeRate = await autofillMissingExchangeRate({
    currency,
    exchangeRate: normalizeExchangeRate(currency, body.exchangeRate),
    issueDate,
    // Áfa tv. 80. §: the teljesítés date's rate when known, else issue date.
    fulfillmentDate,
  });
  const invoice: Invoice = {
    id: body.id ?? createId(),
    // Left blank when not explicit — assigned atomically at finalize (see lib/invoices/service.ts).
    invoiceNumber: body.invoiceNumber ?? "",
    documentType: body.documentType ?? "invoice",
    clientName: body.clientName ?? "",
    clientTaxNumber: body.clientTaxNumber,
    // The partner link carries the party type (and the address fallback for
    // pre-snapshot invoices) NAV needs (lib/nav/customer.ts).
    clientId: body.clientId,
    clientZipCode: body.clientZipCode,
    clientCity: body.clientCity,
    clientAddress: body.clientAddress,
    clientCountry: body.clientCountry,
    clientEuVatNumber: body.clientEuVatNumber,
    issueDate,
    dueDate: body.dueDate ?? now.slice(0, 10),
    fulfillmentDate,
    status: body.status ?? "draft",
    currency,
    exchangeRate,
    lineItems: body.lineItems ?? [],
    notes: body.notes,
    paymentMethod: body.paymentMethod,
    // Dropped here before — a new invoice issued straight from the composer
    // lost its document language and fell back to Hungarian.
    language: isDocumentLanguage(body.language) ? body.language : undefined,
    createdAt: body.createdAt ?? now,
    updatedAt: now,
  };

  // Áfa tv. 169. § e) — the composer resolves status directly (no separate
  // "finalize" call for the internal API — see resolveStatusForAction in
  // components/invoices/composer/composer-logic.ts), so a save whose status
  // already leaves "draft" is a finalize and needs a complete buyer address.
  if (requiresCompleteBuyerAddress(invoice) && !hasBuyerAddress(invoice)) {
    return jsonResponse(
      {
        error:
          "Buyer name and address (clientZipCode, clientCity, clientAddress) are required to finalize an invoice.",
        code: "buyerAddressMissing",
      },
      422
    );
  }

  const before = body.id ? await getInvoiceById(session.user.id, body.id) : null;
  try {
    const saved = await upsertInvoice(session.user.id, invoice);
    // "Véglegesítés" straight from a new composer: report to NAV when
    // configured. Never throws — the result rides along for the UI.
    const nav = await autoSubmitToNavOnFinalize(session.user.id, before, saved);
    return jsonResponse({ invoice: saved, nav }, 201);
  } catch (error) {
    if (error instanceof PlanLimitReachedError) return planLimitResponse(error);
    if (error instanceof CompanyProfileIncompleteError) {
      return jsonResponse(
        {
          error: "Company profile is incomplete.",
          code: "companyProfileIncomplete",
          missingFields: error.missingFields,
        },
        422
      );
    }
    if (error instanceof EuBuyerVatNumberMissingError) {
      return jsonResponse({ error: error.message, code: error.code }, 422);
    }
    if (error instanceof LegacyVatCategoryError) {
      return jsonResponse({ error: error.message, code: error.code }, 422);
    }
    if (error instanceof VatChoiceNotAllowedError) {
      return jsonResponse(vatChoiceErrorBody(error), 422);
    }
    if (error instanceof FulfillmentDateRequiredError) {
      // A recurring-origin draft needs a teljesítés date the user entered.
      return jsonResponse(
        {
          error: "The fulfillment date (teljesítés dátuma) is required to issue this invoice.",
          code: "fulfillment_date_required",
        },
        422
      );
    }
    if (error instanceof InvoiceAlreadyFinalizedError) {
      // Lost a race against a concurrent finalize of the same draft: the
      // numbering transaction rolled back without taking a number.
      return jsonResponse(
        {
          error: "This invoice is already finalized and can no longer be edited.",
          code: "invoiceFinalized",
        },
        409
      );
    }
    if (error instanceof AdvanceDeductionError) {
      const { status, body } = advanceDeductionErrorResponse(error);
      return jsonResponse(body, status);
    }
    throw error;
  }
}
