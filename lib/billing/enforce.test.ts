jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/billing/store", () => ({ getBillingAccount: jest.fn(), referencedDocumentIssued: jest.fn() }));

import { assertCanIssueDocument, assertCanUseFeature, assertQuotaAvailable, PlanFeatureNotIncludedError, PlanLimitReachedError, PlanQuotaReachedError } from "@/lib/billing/enforce";
import { getBillingAccount, referencedDocumentIssued } from "@/lib/billing/store";

const getAcct = getBillingAccount as jest.Mock;
const referenced = referencedDocumentIssued as jest.Mock;
const ORIGINAL = { ...process.env };

beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...ORIGINAL };
  delete process.env.BILLING_ENFORCEMENT_ENABLED;
  delete process.env.BILLING_GRANDFATHER_UNTIL;
});
afterAll(() => {
  process.env = ORIGINAL;
});

const freeAcct = (documentsThisMonth: number) => ({ createdAt: new Date("2026-12-05"), subscription: null, documentsThisMonth });
const tx = { select: jest.fn() } as never;

describe("assertCanIssueDocument", () => {
  it("does nothing, and never touches the database, while enforcement is off", async () => {
    await expect(assertCanIssueDocument("u1", "invoice")).resolves.toBeUndefined();
    await expect(assertCanIssueDocument("u1", "storno")).resolves.toBeUndefined();
    expect(getAcct).not.toHaveBeenCalled();
    expect(referenced).not.toHaveBeenCalled();
  });

  describe("enforcement on", () => {
    beforeEach(() => {
      process.env.BILLING_ENFORCEMENT_ENABLED = "true";
      process.env.BILLING_GRANDFATHER_UNTIL = "2026-12-01";
    });

    it("throws PlanLimitReachedError (402, planLimitReached) over the free limit", async () => {
      getAcct.mockResolvedValue(freeAcct(15));
      const err = await assertCanIssueDocument("u1", "invoice").catch((e) => e);
      expect(err).toBeInstanceOf(PlanLimitReachedError);
      expect(err).toMatchObject({ code: "planLimitReached", status: 402, limit: 15 });
    });

    it("counts and checks on the caller's transaction handle", async () => {
      getAcct.mockResolvedValue(freeAcct(3));
      await assertCanIssueDocument("u1", "receipt", { tx });
      expect(getAcct).toHaveBeenCalledWith("u1", undefined, tx);
    });

    it("allows a storno that references an issued document, even over the limit, without counting", async () => {
      referenced.mockResolvedValue(true);
      getAcct.mockResolvedValue(freeAcct(500));
      await expect(assertCanIssueDocument("u1", "storno", { tx, referencedDocumentId: "orig-1" })).resolves.toBeUndefined();
      await expect(assertCanIssueDocument("u1", "modify", { tx, referencedDocumentId: "orig-1" })).resolves.toBeUndefined();
      expect(referenced).toHaveBeenCalledWith("u1", "orig-1", tx);
      expect(getAcct).not.toHaveBeenCalled();
    });

    it("treats a storno/helyesbítő WITHOUT a valid issued reference as a normal document (blocked over the limit)", async () => {
      getAcct.mockResolvedValue(freeAcct(15));
      // no reference at all
      await expect(assertCanIssueDocument("u1", "storno")).rejects.toBeInstanceOf(PlanLimitReachedError);
      // reference to a draft / foreign / missing document
      referenced.mockResolvedValue(false);
      await expect(assertCanIssueDocument("u1", "modify", { referencedDocumentId: "someone-elses" })).rejects.toBeInstanceOf(PlanLimitReachedError);
    });

    it("an unreferenced storno under the limit is allowed (it is simply counted)", async () => {
      getAcct.mockResolvedValue(freeAcct(2));
      await expect(assertCanIssueDocument("u1", "storno")).resolves.toBeUndefined();
    });

    it("fails open when the account row is missing", async () => {
      getAcct.mockResolvedValue(null);
      await expect(assertCanIssueDocument("u1", "invoice")).resolves.toBeUndefined();
    });
  });
});

describe("assertCanUseFeature", () => {
  const paidAcct = (plan: string) => ({ createdAt: new Date("2026-12-05"), subscription: { plan, status: "active" }, documentsThisMonth: 0 });

  it("does nothing, and never touches the database, while enforcement is off", async () => {
    await expect(assertCanUseFeature("u1", "api")).resolves.toBeUndefined();
    await expect(assertCanUseFeature("u1", "bankMatching")).resolves.toBeUndefined();
    expect(getAcct).not.toHaveBeenCalled();
  });

  describe("enforcement on", () => {
    beforeEach(() => {
      process.env.BILLING_ENFORCEMENT_ENABLED = "true";
      process.env.BILLING_GRANDFATHER_UNTIL = "2026-12-01";
    });

    it("throws PlanFeatureNotIncludedError (402, planFeatureNotIncluded) when the plan lacks the feature", async () => {
      getAcct.mockResolvedValue(freeAcct(0));
      const err = await assertCanUseFeature("u1", "api").catch((e) => e);
      expect(err).toBeInstanceOf(PlanFeatureNotIncludedError);
      expect(err).toMatchObject({ code: "planFeatureNotIncluded", status: 402, feature: "api" });
      getAcct.mockResolvedValue(paidAcct("alap"));
      await expect(assertCanUseFeature("u1", "bankMatching")).rejects.toMatchObject({ feature: "bankMatching" });
    });

    it("allows a plan that includes the feature", async () => {
      getAcct.mockResolvedValue(paidAcct("pro"));
      await expect(assertCanUseFeature("u1", "api")).resolves.toBeUndefined();
      await expect(assertCanUseFeature("u1", "bankMatching")).resolves.toBeUndefined();
    });

    it("allows grandfathered (beta) accounts", async () => {
      getAcct.mockResolvedValue({ ...freeAcct(0), createdAt: new Date("2026-11-01") });
      await expect(assertCanUseFeature("u1", "api")).resolves.toBeUndefined();
    });

    it("fails open when the account row is missing", async () => {
      getAcct.mockResolvedValue(null);
      await expect(assertCanUseFeature("u1", "api")).resolves.toBeUndefined();
    });
  });
});

describe("assertQuotaAvailable", () => {
  const count = jest.fn();
  const paidAcct = (plan: string) => ({ createdAt: new Date("2026-12-05"), subscription: { plan, status: "active" }, documentsThisMonth: 0 });

  it("does nothing, and counts nothing, while enforcement is off", async () => {
    await expect(assertQuotaAvailable("acc1", "users", count)).resolves.toBeUndefined();
    expect(getAcct).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });

  describe("enforcement on", () => {
    beforeEach(() => {
      process.env.BILLING_ENFORCEMENT_ENABLED = "true";
      process.env.BILLING_GRANDFATHER_UNTIL = "2026-12-01";
    });

    it("throws PlanQuotaReachedError (402, planQuotaReached) at the plan's count", async () => {
      getAcct.mockResolvedValue(freeAcct(0));
      count.mockResolvedValue(1);
      const err = await assertQuotaAvailable("acc1", "users", count).catch((e) => e);
      expect(err).toBeInstanceOf(PlanQuotaReachedError);
      expect(err).toMatchObject({ code: "planQuotaReached", status: 402, quota: "users", limit: 1 });
      expect(getAcct).toHaveBeenCalledWith("acc1");
    });

    it("allows below the count, and never counts on an unlimited plan", async () => {
      getAcct.mockResolvedValue(paidAcct("pro"));
      count.mockResolvedValue(2);
      await expect(assertQuotaAvailable("acc1", "billingAccounts", count)).resolves.toBeUndefined();
      count.mockClear();
      getAcct.mockResolvedValue(paidAcct("uzlet"));
      await expect(assertQuotaAvailable("acc1", "users", count)).resolves.toBeUndefined();
      expect(count).not.toHaveBeenCalled();
    });

    it("fails open when the account row is missing", async () => {
      getAcct.mockResolvedValue(null);
      await expect(assertQuotaAvailable("acc1", "webshopShops", count)).resolves.toBeUndefined();
    });
  });
});
