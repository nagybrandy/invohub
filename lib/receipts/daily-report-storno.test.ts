// lib/receipts/daily-report-storno.test.ts
// Sztornó (cancelling) receipts in the NAV eRECEIPT daily report: they are
// "modifying documents" (modifyingDocument may be negative,
// numberOfModifyingDocument counts them) — see
// docs/plans/2026-09-18-e-nyugta-nav-receipt-api.md §1.2.
import { buildDailyReceiptReports } from "@/lib/receipts/daily-report";
import type { DailyReportReceiptInput } from "@/lib/receipts/daily-report";

const baseOpts = {
  taxPayerId: "12345678",
  issuingSoftwareName: "InvoHub",
  applicableDate: "2026-12-03",
};

type Lines = { vatRate: number; quantity: number; unitPrice: number }[];

const sale = (receiptNumber: string, lineItems: Lines): DailyReportReceiptInput => ({
  receiptNumber,
  currency: "HUF",
  lineItems,
});

const storno = (receiptNumber: string, stornoOf: string, lineItems: Lines): DailyReportReceiptInput => ({
  receiptNumber,
  currency: "HUF",
  lineItems,
  stornoOfReceiptId: stornoOf,
});

describe("buildDailyReceiptReports — sztornó receipts", () => {
  it("reports a sztornó as a negative modifyingDocument in its own VAT category, not as a sale", () => {
    const { reports } = buildDailyReceiptReports(
      [
        sale("NYG-001", [{ vatRate: 27, quantity: 1, unitPrice: 1000 }]),
        storno("NYG-002", "id-NYG-001", [{ vatRate: 27, quantity: -1, unitPrice: 1000 }]),
      ],
      baseOpts
    );
    const report = reports[0];
    const cat = report.vatCategoryItems.find((c) => c.vat === "27%")!;
    expect(cat.saleDocument).toBeCloseTo(1270, 2);
    expect(cat.modifyingDocument).toBeCloseTo(-1270, 2);
    expect(report.numberOfSaleDocument).toBe(1);
    expect(report.numberOfModifyingDocument).toBe(1);
    // Original + its sztornó net to zero.
    expect(report.total).toBe(0);
  });

  it("reports a day holding only a sztornó of an earlier day's receipt (sale 0, negative modifying)", () => {
    const { reports } = buildDailyReceiptReports(
      [storno("NYG-005", "id-old", [{ vatRate: 5, quantity: -2, unitPrice: 500 }])],
      baseOpts
    );
    const report = reports[0];
    expect(report.numberOfSaleDocument).toBe(0);
    expect(report.numberOfModifyingDocument).toBe(1);
    expect(report.serialNumber).toBe("NYG-005");
    expect(report.vatCategoryItems).toEqual([{ vat: "5%", saleDocument: 0, modifyingDocument: -1050 }]);
    expect(report.total).toBe(-1050);
  });

  it("keeps saleDocument non-negative in every category", () => {
    const { reports } = buildDailyReceiptReports(
      [
        sale("NYG-001", [{ vatRate: 27, quantity: 1, unitPrice: 100 }]),
        storno("NYG-002", "x", [{ vatRate: 5, quantity: -1, unitPrice: 100 }]),
      ],
      baseOpts
    );
    for (const c of reports[0].vatCategoryItems) expect(c.saleDocument).toBeGreaterThanOrEqual(0);
  });
});
