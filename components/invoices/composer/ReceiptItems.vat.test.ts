// components/invoices/composer/ReceiptItems.vat.test.ts
// The receipt line VAT select offers "TAM" (tárgyi adómentes): it means 0%
// plus vatCategory TAM, which the NAV daily report files under "Egyéb".
import { receiptVatPatch, receiptVatSelectValue } from "@/components/invoices/composer/ReceiptItems";

jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({}) }));

describe("receipt line VAT select", () => {
  it("TAM means 0% with vatCategory TAM", () => {
    expect(receiptVatPatch("TAM")).toEqual({ vatRate: 0, vatCategory: "TAM" });
    expect(receiptVatSelectValue({ vatRate: 0, vatCategory: "TAM" })).toBe("TAM");
  });

  it("a rate clears TAM", () => {
    expect(receiptVatPatch("0")).toEqual({ vatRate: 0, vatCategory: undefined });
    expect(receiptVatSelectValue({ vatRate: 0 })).toBe("0");
    expect(receiptVatSelectValue({ vatRate: 27 })).toBe("27");
  });
});
