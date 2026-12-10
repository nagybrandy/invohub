// lib/receipts/daily-report.ts
// Groups a day's receipts into per-currency NAV eRECEIPT CreateReceiptRequest
// reports. HUF groups become a report; non-HUF groups are refused (blocked)
// because InvoHub stores no exchange rate on a receipt — see
// docs/plans/2026-09-18-e-nyugta-nav-receipt-api.md §1.3. A VAT-registered
// company's HUF day that holds a total-only receipt is refused too
// (missing_vat_rate) — see the comment at hasTotalOnly.
import type { DailyReceiptReport, ReceiptVatCategoryItem } from "@/lib/nav-receipt/types";
import { toNavVatCategory, type NavVatCategory } from "@/lib/nav-receipt/vat-category";
import type { NavReceiptBlockedReason } from "@/lib/receipts/nav-error-code";
import { compareReceiptNumbers } from "@/lib/receipts/numbers";

export type DailyReportReceiptInput = {
  receiptNumber: string;
  currency: string;
  lineItems: { vatRate: number; quantity: number; unitPrice: number; vatCategory?: string | null }[];
  /**
   * Gross total as stored on the receipt. Only read for a total-only
   * ("simple") receipt, which has no line items — negative on its sztornó.
   */
  totalAmount?: number;
  /** Set on a sztornó (cancelling) receipt — reported as a modifying document. */
  stornoOfReceiptId?: string | null;
};

export type BuildDailyReceiptReportsOptions = {
  taxPayerId: string;
  issuingSoftwareName: string;
  /** yyyy-MM-dd */
  applicableDate: string;
  vatExempt?: boolean;
};

export type BlockedReceiptGroup = {
  currency: string;
  reason: NavReceiptBlockedReason;
  receiptCount: number;
};

export type BuildDailyReceiptReportsResult = {
  reports: DailyReceiptReport[];
  blocked: BlockedReceiptGroup[];
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function buildDailyReceiptReports(
  receipts: DailyReportReceiptInput[],
  opts: BuildDailyReceiptReportsOptions
): BuildDailyReceiptReportsResult {
  const byCurrency = new Map<string, DailyReportReceiptInput[]>();
  for (const r of receipts) {
    const list = byCurrency.get(r.currency) ?? [];
    list.push(r);
    byCurrency.set(r.currency, list);
  }

  const reports: DailyReceiptReport[] = [];
  const blocked: BlockedReceiptGroup[] = [];

  for (const [currency, group] of byCurrency) {
    if (currency !== "HUF") {
      blocked.push({ currency, reason: "missing_exchange_rate", receiptCount: group.length });
      continue;
    }

    // A total-only receipt has a gross amount but no tax rate. For an AAM
    // company every receipt is "Alanyi adómentes" anyway; for anyone else
    // the rate is unknown and the whole HUF day is refused rather than
    // reported with a guessed rate (or, as before, silently left out of
    // the sums while still counted).
    const hasTotalOnly = group.some((r) => r.lineItems.length === 0);
    if (hasTotalOnly && !opts.vatExempt) {
      blocked.push({ currency, reason: "missing_vat_rate", receiptCount: group.length });
      continue;
    }

    const saleTotals = new Map<NavVatCategory, number>();
    const modifyingTotals = new Map<NavVatCategory, number>();
    let numberOfSaleDocument = 0;
    let numberOfModifyingDocument = 0;
    for (const receipt of group) {
      const isStorno = Boolean(receipt.stornoOfReceiptId);
      if (isStorno) numberOfModifyingDocument += 1;
      else numberOfSaleDocument += 1;
      const totals = isStorno ? modifyingTotals : saleTotals;
      if (receipt.lineItems.length === 0) {
        // Only reached for an AAM company (see hasTotalOnly above).
        const category = toNavVatCategory(0, { vatExempt: true });
        totals.set(category, round2((totals.get(category) ?? 0) + (receipt.totalAmount ?? 0)));
        if (!saleTotals.has(category)) saleTotals.set(category, 0);
        if (!modifyingTotals.has(category)) modifyingTotals.set(category, 0);
        continue;
      }
      for (const item of receipt.lineItems) {
        const gross = item.quantity * item.unitPrice * (1 + item.vatRate / 100);
        const category = toNavVatCategory(item.vatRate, {
          vatExempt: opts.vatExempt,
          tam: item.vatCategory === "TAM",
        });
        totals.set(category, round2((totals.get(category) ?? 0) + gross));
        // Both columns are always present per category, even when one is 0.
        if (!saleTotals.has(category)) saleTotals.set(category, 0);
        if (!modifyingTotals.has(category)) modifyingTotals.set(category, 0);
      }
    }

    const vatCategoryItems: ReceiptVatCategoryItem[] = Array.from(saleTotals.keys()).map((vat) => ({
      vat,
      saleDocument: saleTotals.get(vat) ?? 0,
      modifyingDocument: modifyingTotals.get(vat) ?? 0,
    }));

    const total = round2(
      vatCategoryItems.reduce((sum, item) => sum + item.saleDocument + item.modifyingDocument, 0)
    );

    const serialNumber = [...group].sort((a, b) => compareReceiptNumbers(a.receiptNumber, b.receiptNumber))[0]
      .receiptNumber;

    reports.push({
      taxPayerId: opts.taxPayerId,
      issuingSoftwareName: opts.issuingSoftwareName,
      applicableDate: opts.applicableDate,
      serialNumber,
      currency,
      exchangeRate: null,
      vatCategoryItems,
      total,
      numberOfSaleDocument,
      numberOfModifyingDocument,
    });
  }

  return { reports, blocked };
}
