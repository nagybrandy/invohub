import { incomingSyncErrorKey, sortIncoming } from "@/lib/nav/incoming-ui";

describe("incomingSyncErrorKey", () => {
  it("maps known sync refusals to their own message, everything else to the generic one", () => {
    expect(incomingSyncErrorKey("navDemoMode")).toBe("invoices.incoming.errors.navDemoMode");
    expect(incomingSyncErrorKey("navOwnCredentialsRequired")).toBe("invoices.incoming.errors.navOwnCredentialsRequired");
    expect(incomingSyncErrorKey("navCredentials")).toBe("invoices.incoming.errors.navCredentials");
    expect(incomingSyncErrorKey("navUnavailable")).toBe("invoices.incoming.errors.navUnavailable");
    expect(incomingSyncErrorKey(undefined)).toBe("invoices.incoming.errors.generic");
    expect(incomingSyncErrorKey("weird")).toBe("invoices.incoming.errors.generic");
  });
});

describe("sortIncoming", () => {
  it("orders by issue date, newest first, then supplier", () => {
    const rows = [
      { id: "a", issueDate: "2026-11-01", supplierName: "B" },
      { id: "b", issueDate: "2026-12-01", supplierName: "A" },
      { id: "c", issueDate: "2026-11-01", supplierName: "A" },
    ];
    expect(sortIncoming(rows).map((r) => r.id)).toEqual(["b", "c", "a"]);
  });
});
