// Invites, new billing accounts and webshop connections refuse with 402
// planQuotaReached when the plan's count is used up. The check itself lives in
// lib/billing/enforce (mocked here) and is a no-op while enforcement is off.
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/auth", () => ({ auth: { api: { getSession: jest.fn() } } }));
jest.mock("@/lib/workspaces/service", () => {
  class InviteLimitError extends Error {}
  class WorkspaceLimitError extends Error {}
  return {
    InviteLimitError,
    WorkspaceLimitError,
    createInvite: jest.fn(),
    listPendingInvites: jest.fn(),
    createWorkspace: jest.fn(),
    listAccounts: jest.fn(),
    getAccountRole: jest.fn(),
    countAccountSeats: jest.fn(),
    countOwnedBillingAccounts: jest.fn(),
  };
});
jest.mock("@/lib/webshop/connections", () => {
  class WebshopValidationError extends Error {}
  return { WebshopValidationError, createConnection: jest.fn(), listConnections: jest.fn(), countConnections: jest.fn() };
});
jest.mock("@/lib/billing/enforce", () => {
  const actual = jest.requireActual("@/lib/billing/errors");
  return { assertQuotaAvailable: jest.fn(), PlanQuotaReachedError: actual.PlanQuotaReachedError };
});

import { POST as invite } from "@/app/api/workspaces/invites+api";
import { POST as newWorkspace } from "@/app/api/workspaces+api";
import { POST as connectShop } from "@/app/api/webshop/connections+api";
import { auth } from "@/lib/auth";
import { assertQuotaAvailable } from "@/lib/billing/enforce";
import { PlanQuotaReachedError } from "@/lib/billing/errors";
import { countAccountSeats, countOwnedBillingAccounts, createInvite, createWorkspace } from "@/lib/workspaces/service";
import { countConnections, createConnection } from "@/lib/webshop/connections";

const getSession = auth.api.getSession as unknown as jest.Mock;
const assertQuota = assertQuotaAvailable as jest.Mock;
const json = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  jest.clearAllMocks();
  getSession.mockResolvedValue({ user: { id: "u1", email: "owner@example.hu", name: "Owner" } });
});

async function expectQuota402(res: Response, quota: string) {
  expect(res.status).toBe(402);
  expect(await res.json()).toMatchObject({ code: "planQuotaReached", quota, limit: 1 });
}

describe("plan quotas on creation routes", () => {
  it("POST /api/workspaces/invites checks the account's user seats", async () => {
    assertQuota.mockRejectedValueOnce(new PlanQuotaReachedError("users", 1));
    await expectQuota402(await invite(json("/api/workspaces/invites", { email: "konyvelo@example.hu", role: "accountant" })), "users");
    expect(createInvite).not.toHaveBeenCalled();
    const [accountId, quota, counter] = assertQuota.mock.calls[0];
    expect([accountId, quota]).toEqual(["u1", "users"]);
    await counter();
    expect(countAccountSeats).toHaveBeenCalledWith("u1");
  });

  it("POST /api/workspaces checks the person's own plan for billing accounts", async () => {
    assertQuota.mockRejectedValueOnce(new PlanQuotaReachedError("billingAccounts", 1));
    await expectQuota402(await newWorkspace(json("/api/workspaces", { name: "Második Kft" })), "billingAccounts");
    expect(createWorkspace).not.toHaveBeenCalled();
    const [accountId, quota, counter] = assertQuota.mock.calls[0];
    expect([accountId, quota]).toEqual(["u1", "billingAccounts"]);
    await counter();
    expect(countOwnedBillingAccounts).toHaveBeenCalledWith("u1");
  });

  it("POST /api/webshop/connections checks the webshop count", async () => {
    assertQuota.mockRejectedValueOnce(new PlanQuotaReachedError("webshopShops", 1));
    const res = await connectShop(json("/api/webshop/connections", { platform: "woocommerce", name: "Bolt", shopUrl: "https://bolt.hu" }));
    await expectQuota402(res, "webshopShops");
    expect(createConnection).not.toHaveBeenCalled();
    const [, quota, counter] = assertQuota.mock.calls[0];
    expect(quota).toBe("webshopShops");
    await counter();
    expect(countConnections).toHaveBeenCalledWith("u1");
  });

  it("creates as before when the quota allows it", async () => {
    (createWorkspace as jest.Mock).mockResolvedValue({ id: "w1", name: "Második Kft" });
    expect((await newWorkspace(json("/api/workspaces", { name: "Második Kft" }))).status).toBe(201);
  });
});
