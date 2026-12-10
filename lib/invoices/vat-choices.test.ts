// lib/invoices/vat-choices.test.ts
import {
  allowedVatCategories,
  buyerHasTaxNumber,
  TAM_ACTIVITIES,
  tamActivityFromReason,
  tamExemptionReason,
  vatChoiceProblem,
} from "@/lib/invoices/vat-choices";

describe("buyerHasTaxNumber", () => {
  it("is true only for a well-formed Hungarian tax number (domestic reverse charge)", () => {
    expect(buyerHasTaxNumber({ taxNumber: "12345678-1-42" })).toBe(true);
    expect(buyerHasTaxNumber({ taxNumber: "abc" })).toBe(false);
    expect(buyerHasTaxNumber({ euVatNumber: "DE123456789" } as never)).toBe(false);
  });

  it("is false for a buyer without either (private person)", () => {
    expect(buyerHasTaxNumber({})).toBe(false);
    expect(buyerHasTaxNumber({ taxNumber: "  ", euVatNumber: "" })).toBe(false);
    expect(buyerHasTaxNumber({ taxNumber: null, euVatNumber: null })).toBe(false);
  });
});

describe("allowedVatCategories", () => {
  it("offers AAM only to a subjectively exempt (alanyi mentes) seller, and nothing else", () => {
    expect(allowedVatCategories({ sellerVatExempt: true, buyerHasTaxNumber: true })).toEqual(["AAM"]);
  });

  it("never offers AAM to a VAT-registered seller", () => {
    expect(allowedVatCategories({ sellerVatExempt: false, buyerHasTaxNumber: true })).not.toContain("AAM");
  });

  it("offers reverse charge (FAD) only when the buyer has a tax number", () => {
    expect(allowedVatCategories({ sellerVatExempt: false, buyerHasTaxNumber: true })).toContain("FAD");
    expect(allowedVatCategories({ sellerVatExempt: false, buyerHasTaxNumber: false })).not.toContain("FAD");
  });

  it("keeps normal and TAM for a VAT-registered seller", () => {
    const allowed = allowedVatCategories({ sellerVatExempt: false, buyerHasTaxNumber: false });
    expect(allowed).toEqual(expect.arrayContaining(["normal", "TAM"]));
  });
});

describe("TAM activities", () => {
  it("each activity carries an Áfa tv. legal reference in its printed reason", () => {
    expect(TAM_ACTIVITIES.length).toBeGreaterThan(0);
    for (const a of TAM_ACTIVITIES) {
      expect(a.legalRef).toMatch(/^Áfa tv\. 8[56]\. §/);
      expect(tamExemptionReason(a.id)).toContain(a.legalRef);
      expect(tamExemptionReason(a.id)).toMatch(/^Tárgyi adómentes/);
      // NAV OSA vatExemption.reason is at most 200 characters.
      expect(tamExemptionReason(a.id).length).toBeLessThanOrEqual(200);
    }
  });

  it("round-trips an activity through its printed reason", () => {
    for (const a of TAM_ACTIVITIES) expect(tamActivityFromReason(tamExemptionReason(a.id))).toBe(a.id);
    expect(tamActivityFromReason("Tárgyi adómentes")).toBeUndefined();
    expect(tamActivityFromReason(undefined)).toBeUndefined();
  });

  it("references education as Áfa tv. 85. § (1) i) and rental as 86. § (1) l)", () => {
    expect(TAM_ACTIVITIES.find((a) => a.id === "education")?.legalRef).toBe("Áfa tv. 85. § (1) i)");
    expect(TAM_ACTIVITIES.find((a) => a.id === "realEstateRental")?.legalRef).toBe("Áfa tv. 86. § (1) l)");
  });
});

describe("vatChoiceProblem", () => {
  const registered = { sellerVatExempt: false, buyerHasTaxNumber: true };
  const privateBuyer = { sellerVatExempt: false, buyerHasTaxNumber: false };

  it("accepts a taxed line", () => {
    expect(vatChoiceProblem({ vatCategory: "normal" }, privateBuyer)).toBeUndefined();
  });

  it("refuses AAM from a VAT-registered seller", () => {
    expect(vatChoiceProblem({ vatCategory: "AAM" }, registered)).toBe("aamNotExempt");
  });

  it("refuses reverse charge to a buyer without a tax number", () => {
    expect(vatChoiceProblem({ vatCategory: "FAD" }, privateBuyer)).toBe("reverseChargeNeedsTaxNumber");
    expect(vatChoiceProblem({ vatCategory: "FAD" }, registered)).toBeUndefined();
  });

  it("asks for a TAM activity (legal reference) on a TAM line", () => {
    expect(vatChoiceProblem({ vatCategory: "TAM" }, registered)).toBe("tamNeedsActivity");
    expect(vatChoiceProblem({ vatCategory: "TAM", vatExemptionReason: "Tárgyi adómentes" }, registered)).toBe(
      "tamNeedsActivity"
    );
    expect(
      vatChoiceProblem({ vatCategory: "TAM", vatExemptionReason: tamExemptionReason("education") }, registered)
    ).toBeUndefined();
    // A hand-written reason with its own legal reference (API, older invoices) is accepted.
    expect(
      vatChoiceProblem({ vatCategory: "TAM", vatExemptionReason: "Tárgyi adómentes – Áfa tv. 85. § (1) e)" }, registered)
    ).toBeUndefined();
    // NAV's reason field holds at most 200 characters.
    expect(
      vatChoiceProblem({ vatCategory: "TAM", vatExemptionReason: `Áfa tv. 85. § ${"x".repeat(200)}` }, registered)
    ).toBe("tamNeedsActivity");
  });

  it("refuses a VAT-rated line from an exempt seller (audit 2026-12-08 #2: API/MCP could issue 27%)", () => {
    const exempt = { sellerVatExempt: true, buyerHasTaxNumber: false };
    expect(vatChoiceProblem({ vatCategory: "normal" }, exempt)).toBe("sellerExemptCannotChargeVat");
    expect(vatChoiceProblem({ vatCategory: "AAM" }, exempt)).toBeUndefined();
  });

  it("leaves an exempt seller's other special treatments alone (no verified rule for them yet)", () => {
    const exempt = { sellerVatExempt: true, buyerHasTaxNumber: false };
    for (const c of ["TAM", "FAD", "ATK"] as const) expect(vatChoiceProblem({ vatCategory: c }, exempt)).toBeUndefined();
  });
});
