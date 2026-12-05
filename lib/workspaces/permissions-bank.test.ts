import { canPerform } from "@/lib/workspaces/permissions";
import { resolveIdParam } from "@/lib/api/resolve-id-param";

describe("bank routes in the workspace model", () => {
  it("accountants may write bank matching; viewers may only read", () => {
    expect(canPerform("accountant", "POST", "/api/bank/transactions/t1/confirm")).toBe(true);
    expect(canPerform("accountant", "POST", "/api/bank/imports")).toBe(true);
    expect(canPerform("viewer", "POST", "/api/bank/matches/m1/undo")).toBe(false);
    expect(canPerform("viewer", "GET", "/api/bank/transactions")).toBe(true);
  });

  it("resolves ids from bank URLs when router params are missing", async () => {
    expect(await resolveIdParam(new Request("http://x/api/bank/transactions/abc/confirm"))).toBe("abc");
    expect(await resolveIdParam(new Request("http://x/api/bank/matches/m9/undo"))).toBe("m9");
  });
});
