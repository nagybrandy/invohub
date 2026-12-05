import { canPerform } from "@/lib/workspaces/permissions";
import { resolveIdParam } from "@/lib/api/resolve-id-param";

describe("bank routes in the workspace model", () => {
  // Owner decision 2026-12-05: same as Számlázz.hu's matrix (2025-06) - the
  // accountant roles view AND edit the bank transaction list and record payment
  // status; the read-only auditor role can only view it.
  it("owner, admin and accountant may write bank matching", () => {
    for (const role of ["owner", "admin", "accountant"] as const) {
      expect(canPerform(role, "POST", "/api/bank/transactions/t1/confirm")).toBe(true);
      expect(canPerform(role, "POST", "/api/bank/imports")).toBe(true);
      expect(canPerform(role, "POST", "/api/bank/matches/m1/undo")).toBe(true);
    }
  });

  it("viewer may GET the bank routes but not mutate them", () => {
    for (const path of ["/api/bank/transactions", "/api/bank/transactions/t1", "/api/bank/imports", "/api/bank/summary"]) {
      expect(canPerform("viewer", "GET", path)).toBe(true);
    }
    for (const path of [
      "/api/bank/imports",
      "/api/bank/transactions/t1/confirm",
      "/api/bank/transactions/t1/reject",
      "/api/bank/transactions/t1/ignore",
      "/api/bank/transactions/t1/restore",
      "/api/bank/matches/m1/undo",
    ]) {
      expect(canPerform("viewer", "POST", path)).toBe(false);
    }
  });

  it("resolves ids from bank URLs when router params are missing", async () => {
    expect(await resolveIdParam(new Request("http://x/api/bank/transactions/abc/confirm"))).toBe("abc");
    expect(await resolveIdParam(new Request("http://x/api/bank/matches/m9/undo"))).toBe("m9");
  });
});
