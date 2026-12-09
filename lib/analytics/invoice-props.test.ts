/** @jest-environment node */
import { invoiceIssuedProps } from "@/lib/analytics/invoice-props";
import { validateEventProps } from "@/lib/analytics/events";

const line = (vatCategory: string) => ({ vatCategory }) as never;

describe("invoiceIssuedProps", () => {
  it("summarises the document without any content", () => {
    const props = invoiceIssuedProps({
      documentType: "invoice",
      currency: "EUR",
      lineItems: [line("AAM"), line("AAM")],
      clientName: "Kiss Péter",
      total: 12345,
    } as never);
    expect(props).toEqual({ type: "invoice", vatCase: "aam", currencyIsHuf: false, lineCount: 2 });
    expect(validateEventProps("invoice_issued", props).ok).toBe(true);
  });

  it("calls a document with several VAT treatments mixed", () => {
    expect(
      invoiceIssuedProps({ documentType: "storno", currency: "HUF", lineItems: [line("normal"), line("FAD")] } as never),
    ).toMatchObject({ type: "storno", vatCase: "mixed", currencyIsHuf: true });
  });

  it("maps every VAT category to an allowed value", () => {
    for (const c of ["normal", "AAM", "TAM", "KBAET", "AHK", "FAD", "ATK"]) {
      const props = invoiceIssuedProps({ documentType: "invoice", currency: "HUF", lineItems: [line(c)] } as never);
      expect(validateEventProps("invoice_issued", props).ok).toBe(true);
    }
  });
});
