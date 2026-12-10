jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/db/schema", () => ({ navReceiptSubmission: {} }));
jest.mock("@/lib/nav-receipt/report", () => ({}));

import { dayCorrectionNeed, isReplacedSubmissionStatus } from "@/lib/nav-receipt/day-correction";
import type { DailyReceiptReport } from "@/lib/nav-receipt/types";

const report: DailyReceiptReport = {
  taxPayerId: "12345678",
  issuingSoftwareName: "InvoHub",
  applicableDate: "2026-12-09",
  serialNumber: "1",
  currency: "HUF",
  exchangeRate: null,
  vatCategoryItems: [{ vat: "27%", saleDocument: 1270, modifyingDocument: 0 }],
  total: 1270,
  numberOfSaleDocument: 2,
  numberOfModifyingDocument: 0,
};
const row = {
  id: "s1",
  transactionId: "12345678_20261209_1",
  vatBreakdown: JSON.stringify(report.vatCategoryItems),
  receiptCount: 2,
  cancelledCount: 0,
};

describe("dayCorrectionNeed", () => {
  it("same figures: nothing to send", () => {
    expect(dayCorrectionNeed(row, report)).toBe("same");
  });

  it("other amounts or counts: modify", () => {
    expect(dayCorrectionNeed({ ...row, receiptCount: 1 }, report)).toBe("modify");
    expect(dayCorrectionNeed({ ...row, cancelledCount: 1 }, report)).toBe("modify");
    expect(dayCorrectionNeed(row, { ...report, vatCategoryItems: [{ vat: "27%", saleDocument: 2540, modifyingDocument: 0 }] })).toBe("modify");
  });

  it("nothing reportable any more: invalidate", () => {
    expect(dayCorrectionNeed(row, undefined)).toBe("invalidate");
  });

  it("no NAV id or no stored figures (old / demo rows): unknown, never sent", () => {
    expect(dayCorrectionNeed({ ...row, transactionId: null }, report)).toBe("unknown");
    expect(dayCorrectionNeed({ ...row, vatBreakdown: null }, report)).toBe("unknown");
  });
});

describe("isReplacedSubmissionStatus", () => {
  it("superseded and invalidated rows no longer stand for the day", () => {
    expect(isReplacedSubmissionStatus("superseded")).toBe(true);
    expect(isReplacedSubmissionStatus("invalidated")).toBe(true);
    expect(isReplacedSubmissionStatus("submitted")).toBe(false);
  });
});
