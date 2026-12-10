jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/api-keys/service", () => ({ authenticateApiKey: jest.fn() }));
jest.mock("@/lib/billing/enforce", () => {
  const actual = jest.requireActual("@/lib/billing/errors");
  return { assertCanUseFeature: jest.fn(), PlanFeatureNotIncludedError: actual.PlanFeatureNotIncludedError };
});

import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { authenticateApiKey } from "@/lib/api-keys/service";
import { assertCanUseFeature } from "@/lib/billing/enforce";
import { PlanFeatureNotIncludedError } from "@/lib/billing/errors";

const auth = authenticateApiKey as jest.Mock;
const assertFeature = assertCanUseFeature as jest.Mock;
let n = 0;
const req = () => new Request("http://x/api/v1/y", { headers: { Authorization: "Bearer pk:sk" } });
const record = (scopes: string[] | null) => {
  n += 1;
  return { id: `plan-key${n}`, userId: "owner1", scopes } as never;
};

beforeEach(() => jest.clearAllMocks());

describe("requireApiKeyForV1 plan entitlement", () => {
  it("checks the API feature of the key owner's plan for a full-access key", async () => {
    auth.mockResolvedValue(record(null));
    expect((await requireApiKeyForV1(req())).ok).toBe(true);
    expect(assertFeature).toHaveBeenCalledWith("owner1", "api");
  });

  it("answers 402 planFeatureNotIncluded when the plan has no API access", async () => {
    auth.mockResolvedValue(record(null));
    assertFeature.mockRejectedValueOnce(new PlanFeatureNotIncludedError("api"));
    const r = await requireApiKeyForV1(req());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(402);
      expect(await r.response.json()).toMatchObject({ code: "planFeatureNotIncluded", feature: "api" });
    }
  });

  it("does not apply the API feature to webshop-only keys (the webshop has its own limit)", async () => {
    auth.mockResolvedValue(record(["webshop:orders", "webshop:taxpayer"]));
    expect((await requireApiKeyForV1(req(), { scope: "webshop:orders" })).ok).toBe(true);
    expect(assertFeature).not.toHaveBeenCalled();
  });
});
