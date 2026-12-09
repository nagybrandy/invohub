import { canManageWebshopConnections, canReviewWebshopOrders } from "@/lib/webshop/permissions";

describe("canManageWebshopConnections", () => {
  it("allows owner and admin only", () => {
    expect(canManageWebshopConnections("owner")).toBe(true);
    expect(canManageWebshopConnections("admin")).toBe(true);
    expect(canManageWebshopConnections("accountant")).toBe(false);
    expect(canManageWebshopConnections("viewer")).toBe(false);
  });
});

describe("canReviewWebshopOrders", () => {
  it("everyone but the viewer may issue/discard drafts", () => {
    expect(canReviewWebshopOrders("owner")).toBe(true);
    expect(canReviewWebshopOrders("admin")).toBe(true);
    expect(canReviewWebshopOrders("accountant")).toBe(true);
    expect(canReviewWebshopOrders("viewer")).toBe(false);
  });
});
