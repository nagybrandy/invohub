jest.mock("@/db", () => ({ db: {} }));
// POST /api/api-keys and POST /api/bank/imports refuse with 402 when the
// account's plan lacks the feature (only ever while billing enforcement is on;
// the check itself lives in lib/billing/enforce and is mocked here).
jest.mock("@/lib/auth", () => ({ auth: { api: { getSession: jest.fn() } } }));
jest.mock("@/lib/api-keys/service", () => ({ createApiKey: jest.fn(), listApiKeys: jest.fn() }));
jest.mock("@/lib/bank/reconcile", () => ({ importStatement: jest.fn(), MAX_IMPORT_CHARS: 1000 }));
jest.mock("@/lib/bank/deps", () => ({ defaultBankDeps: {} }));
jest.mock("@/lib/analytics/track", () => ({ track: jest.fn() }));
jest.mock("@/lib/billing/enforce", () => {
  const actual = jest.requireActual("@/lib/billing/errors");
  return { assertCanUseFeature: jest.fn(), PlanFeatureNotIncludedError: actual.PlanFeatureNotIncludedError };
});

import { POST as createKey } from "@/app/api/api-keys+api";
import { POST as importBank } from "@/app/api/bank/imports+api";
import { createApiKey } from "@/lib/api-keys/service";
import { importStatement } from "@/lib/bank/reconcile";
import { auth } from "@/lib/auth";
import { assertCanUseFeature } from "@/lib/billing/enforce";
import { PlanFeatureNotIncludedError } from "@/lib/billing/errors";

const getSession = auth.api.getSession as unknown as jest.Mock;
const assertFeature = assertCanUseFeature as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  getSession.mockResolvedValue({ user: { id: "u1" } });
});

const keyRequest = () =>
  new Request("http://localhost/api/api-keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "ERP" }) });
const bankRequest = () => {
  const form = new FormData();
  form.append("file", new Blob(["<Document/>"], { type: "text/xml" }), "kivonat.xml");
  return new Request("http://localhost/api/bank/imports", { method: "POST", body: form });
};

describe("POST /api/api-keys", () => {
  it("creates the key when the plan includes the API", async () => {
    (createApiKey as jest.Mock).mockResolvedValue({ id: "k1" });
    const res = await createKey(keyRequest());
    expect(res.status).toBe(201);
    expect(assertFeature).toHaveBeenCalledWith("u1", "api");
  });

  it("refuses with 402 planFeatureNotIncluded and creates nothing otherwise", async () => {
    assertFeature.mockRejectedValueOnce(new PlanFeatureNotIncludedError("api"));
    const res = await createKey(keyRequest());
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: "planFeatureNotIncluded", feature: "api" });
    expect(createApiKey).not.toHaveBeenCalled();
  });
});

describe("POST /api/bank/imports", () => {
  it("refuses with 402 planFeatureNotIncluded and imports nothing when the plan lacks bank matching", async () => {
    assertFeature.mockRejectedValueOnce(new PlanFeatureNotIncludedError("bankMatching"));
    const res = await importBank(bankRequest());
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: "planFeatureNotIncluded", feature: "bankMatching" });
    expect(importStatement).not.toHaveBeenCalled();
    expect(assertFeature).toHaveBeenCalledWith("u1", "bankMatching");
  });

  it("imports when the plan includes it", async () => {
    (importStatement as jest.Mock).mockResolvedValue({ inserted: 0 });
    const res = await importBank(bankRequest());
    expect(res.status).not.toBe(402);
    expect(importStatement).toHaveBeenCalled();
  });
});
