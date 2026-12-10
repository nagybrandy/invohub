// lib/receipts/daily-report.test.ts
import * as dailyReport from "@/lib/receipts/daily-report";
import { buildDailyReceiptReports } from "@/lib/receipts/daily-report";
import type { DailyReportReceiptInput } from "@/lib/receipts/daily-report";
import type { NavReceiptBlockedReason } from "@/lib/receipts/nav-error-code";

function receipt(
  receiptNumber: string,
  currency: string,
  lineItems: { vatRate: number; quantity: number; unitPrice: number }[]
): DailyReportReceiptInput {
  return { receiptNumber, currency, lineItems };
}

const baseOpts = {
  taxPayerId: "12345678",
  issuingSoftwareName: "InvoHub",
  applicableDate: "2026-09-01",
};

describe("buildDailyReceiptReports", () => {
  it("returns empty reports and blocked for an empty day", () => {
    const result = buildDailyReceiptReports([], baseOpts);
    expect(result).toEqual({ reports: [], blocked: [] });
  });

  it("groups a mixed-rate HUF day into gross sums per NAV category", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-2026-002", "HUF", [{ vatRate: 27, quantity: 1, unitPrice: 1000 }]),
      receipt("NYG-2026-001", "HUF", [
        { vatRate: 27, quantity: 1, unitPrice: 1000 },
        { vatRate: 5, quantity: 2, unitPrice: 500 },
      ]),
    ];

    const { reports, blocked } = buildDailyReceiptReports(receipts, baseOpts);

    expect(blocked).toEqual([]);
    expect(reports).toHaveLength(1);
    const report = reports[0];
    expect(report.currency).toBe("HUF");
    expect(report.exchangeRate).toBeNull();
    expect(report.numberOfSaleDocument).toBe(2);
    expect(report.numberOfModifyingDocument).toBe(0);
    // Lowest receipt number in the group.
    expect(report.serialNumber).toBe("NYG-2026-001");

    const rate27 = report.vatCategoryItems.find((c) => c.vat === "27%");
    const rate5 = report.vatCategoryItems.find((c) => c.vat === "5%");
    expect(rate27?.saleDocument).toBeCloseTo(2540, 2); // 2 x (1000 * 1.27)
    expect(rate5?.saleDocument).toBeCloseTo(1050, 2); // 2 * 500 * 1.05
    expect(report.total).toBeCloseTo(3590, 2);
  });

  it("maps every line to the AAM category for an AAM (vatExempt) company", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-1", "HUF", [{ vatRate: 0, quantity: 1, unitPrice: 1000 }]),
    ];
    const { reports } = buildDailyReceiptReports(receipts, { ...baseOpts, vatExempt: true });
    expect(reports[0].vatCategoryItems).toHaveLength(1);
    expect(reports[0].vatCategoryItems[0].vat).toBe("Alanyi adómentes");
  });

  it("splits a HUF+EUR day into one HUF report and one blocked EUR group", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-1", "HUF", [{ vatRate: 27, quantity: 1, unitPrice: 1000 }]),
      receipt("NYG-2", "EUR", [{ vatRate: 27, quantity: 1, unitPrice: 10 }]),
    ];
    const { reports, blocked } = buildDailyReceiptReports(receipts, baseOpts);

    expect(reports).toHaveLength(1);
    expect(reports[0].currency).toBe("HUF");
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toEqual({ currency: "EUR", reason: "missing_exchange_rate", receiptCount: 1 });
  });

  it("produces no report for a currency group with only non-HUF receipts", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-1", "EUR", [{ vatRate: 27, quantity: 1, unitPrice: 10 }]),
    ];
    const { reports, blocked } = buildDailyReceiptReports(receipts, baseOpts);
    expect(reports).toEqual([]);
    expect(blocked).toEqual([{ currency: "EUR", reason: "missing_exchange_rate", receiptCount: 1 }]);
  });

  // AC1.4: the Hungarian-sentence constant must not exist anywhere in the
  // repo any more — the blocked reason is a stable code from
  // lib/receipts/nav-error-code.ts, not a pre-rendered message.
  it("no longer exports BLOCKED_EXCHANGE_RATE_MESSAGE_HU", () => {
    expect((dailyReport as Record<string, unknown>).BLOCKED_EXCHANGE_RATE_MESSAGE_HU).toBeUndefined();
  });

  it("a blocked group's reason is assignable to NavReceiptBlockedReason and equals the machine code", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-1", "EUR", [{ vatRate: 27, quantity: 1, unitPrice: 10 }]),
    ];
    const { blocked } = buildDailyReceiptReports(receipts, baseOpts);
    const reason: NavReceiptBlockedReason = blocked[0].reason;
    expect(reason).toBe("missing_exchange_rate");
  });

  it("never produces a report with both count fields 0", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-1", "HUF", [{ vatRate: 27, quantity: 1, unitPrice: 1000 }]),
    ];
    const { reports } = buildDailyReceiptReports(receipts, baseOpts);
    for (const report of reports) {
      expect(report.numberOfSaleDocument === 0 && report.numberOfModifyingDocument === 0).toBe(false);
    }
  });

  it("rounds every amount to 2 decimals", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-1", "HUF", [{ vatRate: 27, quantity: 3, unitPrice: 333.333 }]),
    ];
    const { reports } = buildDailyReceiptReports(receipts, baseOpts);
    const category = reports[0].vatCategoryItems[0];
    expect(Number.isInteger(category.saleDocument * 100)).toBe(true);
    expect(Number.isInteger(reports[0].total * 100)).toBe(true);
  });

  it("uses the numerically lowest receipt number as serialNumber past 999", () => {
    const receipts: DailyReportReceiptInput[] = [
      receipt("NYG-2026-1000", "HUF", [{ vatRate: 27, quantity: 1, unitPrice: 100 }]),
      receipt("NYG-2026-999", "HUF", [{ vatRate: 27, quantity: 1, unitPrice: 100 }]),
    ];
    const { reports } = buildDailyReceiptReports(receipts, baseOpts);
    expect(reports[0].serialNumber).toBe("NYG-2026-999");
  });

  // "Simple" (total-only) receipts are stored with no line items, only a
  // gross totalAmount. They must still reach the daily report — NAV wants
  // every receipt's gross amount, per tax rate (Áfa tv. 11. melléklet B).
  it("reports a total-only receipt of an AAM company under Alanyi adómentes", () => {
    const receipts: DailyReportReceiptInput[] = [
      { receiptNumber: "NYG-1", currency: "HUF", lineItems: [], totalAmount: 5000 },
      receipt("NYG-2", "HUF", [{ vatRate: 0, quantity: 1, unitPrice: 1000 }]),
    ];
    const { reports, blocked } = buildDailyReceiptReports(receipts, { ...baseOpts, vatExempt: true });
    expect(blocked).toEqual([]);
    expect(reports[0].vatCategoryItems).toEqual([
      { vat: "Alanyi adómentes", saleDocument: 6000, modifyingDocument: 0 },
    ]);
    expect(reports[0].total).toBe(6000);
    expect(reports[0].numberOfSaleDocument).toBe(2);
  });

  it("reports the sztornó of a total-only AAM receipt as a negative modifying amount", () => {
    const receipts: DailyReportReceiptInput[] = [
      { receiptNumber: "NYG-1", currency: "HUF", lineItems: [], totalAmount: 5000 },
      { receiptNumber: "NYG-2", currency: "HUF", lineItems: [], totalAmount: -5000, stornoOfReceiptId: "r1" },
    ];
    const { reports } = buildDailyReceiptReports(receipts, { ...baseOpts, vatExempt: true });
    expect(reports[0].vatCategoryItems).toEqual([
      { vat: "Alanyi adómentes", saleDocument: 5000, modifyingDocument: -5000 },
    ]);
    expect(reports[0].total).toBe(0);
    expect(reports[0].numberOfModifyingDocument).toBe(1);
  });

  it("refuses (blocks) a HUF day holding a total-only receipt of a VAT-registered company — its tax rate is unknown", () => {
    const receipts: DailyReportReceiptInput[] = [
      { receiptNumber: "NYG-1", currency: "HUF", lineItems: [], totalAmount: 5000 },
      receipt("NYG-2", "HUF", [{ vatRate: 27, quantity: 1, unitPrice: 1000 }]),
    ];
    const { reports, blocked } = buildDailyReceiptReports(receipts, baseOpts);
    expect(reports).toEqual([]);
    expect(blocked).toEqual([{ currency: "HUF", reason: "missing_vat_rate", receiptCount: 2 }]);
  });

  it("reports a TAM line under Egyéb and a plain 0% line under 0%", () => {
    const receipts: DailyReportReceiptInput[] = [
      {
        receiptNumber: "NYG-1",
        currency: "HUF",
        lineItems: [
          { vatRate: 0, quantity: 1, unitPrice: 8000, vatCategory: "TAM" },
          { vatRate: 0, quantity: 1, unitPrice: 1000 },
        ],
      },
    ];
    const { reports } = buildDailyReceiptReports(receipts, baseOpts);
    expect(reports[0].vatCategoryItems).toEqual([
      { vat: "Egyéb", saleDocument: 8000, modifyingDocument: 0 },
      { vat: "0%", saleDocument: 1000, modifyingDocument: 0 },
    ]);
  });

  // Each receipt's gross per rate is rounded on its own (the receipt shows a
  // rounded total), so a simple-mode receipt stored as net 3937.01 @ 27%
  // reports exactly its typed 5000, even many times over.
  it("rounds each receipt's gross per category before summing", () => {
    const receipts: DailyReportReceiptInput[] = Array.from({ length: 20 }, (_, i) =>
      receipt(`NYG-${i + 1}`, "HUF", [{ vatRate: 27, quantity: 1, unitPrice: 3937.01 }])
    );
    const { reports } = buildDailyReceiptReports(receipts, baseOpts);
    expect(reports[0].vatCategoryItems[0].saleDocument).toBe(100000);
    expect(reports[0].total).toBe(100000);
  });
});

