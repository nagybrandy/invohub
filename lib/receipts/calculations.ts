// lib/receipts/calculations.ts
export type ReceiptLineItemCalcInput = {
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  unit?: string;
  /** "TAM" = tárgyi adómentes (always 0%); omitted = a plain rate line. */
  vatCategory?: ReceiptVatCategory;
};

/** Receipt line categories beyond a plain VAT rate. */
export const RECEIPT_VAT_CATEGORIES = ["TAM"] as const;
export type ReceiptVatCategory = (typeof RECEIPT_VAT_CATEGORIES)[number];

export type VatBreakdownEntry = {
  vatRate: number;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  itemCount: number;
};

export function calculateLineItemTotals(items: ReceiptLineItemCalcInput[]) {
  let netTotal = 0;
  let vatTotal = 0;
  const byRate = new Map<number, VatBreakdownEntry>();

  for (const item of items) {
    const net = item.quantity * item.unitPrice;
    const vat = net * (item.vatRate / 100);
    netTotal += net;
    vatTotal += vat;

    const existing = byRate.get(item.vatRate);
    if (existing) {
      existing.netAmount += net;
      existing.vatAmount += vat;
      existing.grossAmount += net + vat;
      existing.itemCount += 1;
    } else {
      byRate.set(item.vatRate, {
        vatRate: item.vatRate,
        netAmount: net,
        vatAmount: vat,
        grossAmount: net + vat,
        itemCount: 1,
      });
    }
  }

  return {
    netTotal,
    vatTotal,
    grossTotal: netTotal + vatTotal,
    vatBreakdown: Array.from(byRate.values()),
  };
}

/**
 * VAT rate a new receipt line starts at. An alanyi adómentes (AAM) sole
 * trader charges no VAT, so their lines start at 0% (reported to NAV under
 * "Alanyi adómentes"); everyone else starts at the 27% general rate.
 */
export function defaultReceiptVatRate(company: { vatExempt?: boolean } | null | undefined): number {
  return company?.vatExempt ? 0 : 27;
}
