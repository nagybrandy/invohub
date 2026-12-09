// lib/invoices/e-invoice/generate.test.ts
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: jest.fn() }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn() }));
jest.mock("@/lib/clients/service", () => ({ getClientById: jest.fn() }));

import { makeInvoice } from "@/__tests__/fixtures/invoices";
import { getClientById } from "@/lib/clients/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { generateEInvoice } from "@/lib/invoices/e-invoice/generate";
import { getInvoiceById } from "@/lib/invoices/service";
import { extractTag } from "@/lib/nav/xml-utils";

const mockInvoice = getInvoiceById as jest.Mock;
const mockCompany = getCompanyByUserId as jest.Mock;
const mockClient = getClientById as jest.Mock;

const company = {
  id: "co-1",
  userId: "user-1",
  name: "Minta Béla e.v.",
  taxNumber: "12345678-2-42",
  address: "Fő utca 1.",
  city: "Budapest",
  zipCode: "1011",
  country: "HU",
  bankAccount: "11111111-22222222-33333333",
  navTechnicalPassword: "sealed-secret",
};

const issued = makeInvoice({
  invoiceNumber: "INV-2026-00007",
  clientZipCode: "6720",
  clientCity: "Szeged",
  clientAddress: "Kárász utca 5.",
  clientCountry: "HU",
});

describe("generateEInvoice", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany.mockResolvedValue(company);
    mockClient.mockResolvedValue(null);
  });

  it("returns notFound for an invoice the user does not own", async () => {
    mockInvoice.mockResolvedValue(null);
    expect(await generateEInvoice("user-1", "inv-x")).toEqual({ ok: false, reason: "notFound" });
    expect(mockInvoice).toHaveBeenCalledWith("user-1", "inv-x");
  });

  it("builds the UBL XML from the user's company and the invoice snapshot", async () => {
    mockInvoice.mockResolvedValue(issued);
    const result = await generateEInvoice("user-1", "inv-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.filename).toBe("INV-2026-00007.ubl.xml");
    expect(extractTag(result.xml, "ID")).toBe("INV-2026-00007");
    expect(result.xml).toContain("Minta Béla e.v.");
    expect(result.xml).not.toContain("sealed-secret");
    expect(mockCompany).toHaveBeenCalledWith("user-1");
  });

  it("fills a pre-snapshot invoice's buyer address from the linked partner", async () => {
    mockInvoice.mockResolvedValue(makeInvoice({ invoiceNumber: "INV-1", clientId: "cl-1" }));
    mockClient.mockResolvedValue({ zipCode: "9021", city: "Győr", address: "Baross út 2.", country: "HU" });
    const result = await generateEInvoice("user-1", "inv-1");
    expect(mockClient).toHaveBeenCalledWith("user-1", "cl-1");
    expect(result.ok && extractTag(result.xml, "AccountingCustomerParty")).toContain("Győr");
  });

  it("resolves the referenced invoice number for a storno", async () => {
    mockInvoice
      .mockResolvedValueOnce({ ...issued, documentType: "storno", originalInvoiceId: "inv-0", lineItems: issued.lineItems.map((l) => ({ ...l, quantity: -l.quantity })) })
      .mockResolvedValueOnce({ ...issued, invoiceNumber: "INV-2026-00001" });
    const result = await generateEInvoice("user-1", "inv-1");
    expect(mockInvoice).toHaveBeenLastCalledWith("user-1", "inv-0");
    expect(result.ok && extractTag(result.xml, "BillingReference")).toContain("INV-2026-00001");
  });

  it("passes builder problems through", async () => {
    mockInvoice.mockResolvedValue({ ...issued, status: "draft", invoiceNumber: "" });
    expect(await generateEInvoice("user-1", "inv-1")).toEqual({
      ok: false,
      reason: "incomplete",
      problems: [{ field: "status", code: "notIssued" }],
    });
  });

  it("reports a missing company profile", async () => {
    mockInvoice.mockResolvedValue(issued);
    mockCompany.mockResolvedValue(null);
    const result = await generateEInvoice("user-1", "inv-1");
    expect(result).toMatchObject({ ok: false, reason: "incomplete" });
  });
});
