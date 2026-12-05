jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/billing/store", () => ({ getBillingAccount: jest.fn() }));

import { assertCanIssueDocument, PlanLimitReachedError } from "@/lib/billing/enforce";
import { getBillingAccount } from "@/lib/billing/store";

const getAcct = getBillingAccount as jest.Mock;
const ORIGINAL = { ...process.env };

beforeEach(() => {
  getAcct.mockReset();
  process.env = { ...ORIGINAL };
  delete process.env.BILLING_ENFORCEMENT_ENABLED;
  delete process.env.BILLING_GRANDFATHER_UNTIL;
});
afterAll(() => {
  process.env = ORIGINAL;
});

const freeAcct = (documentsThisMonth: number) => ({ createdAt: new Date("2026-12-05"), subscription: null, documentsThisMonth });

describe("assertCanIssueDocument", () => {
  it("does nothing, and never touches the database, while enforcement is off", async () => {
    await expect(assertCanIssueDocument("u1", "invoice")).resolves.toBeUndefined();
    expect(getAcct).not.toHaveBeenCalled();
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

    it("allows under the limit", async () => {
      getAcct.mockResolvedValue(freeAcct(3));
      await expect(assertCanIssueDocument("u1", "receipt")).resolves.toBeUndefined();
    });

    it("allows storno and helyesbítő over the limit without even counting", async () => {
      getAcct.mockResolvedValue(freeAcct(500));
      await expect(assertCanIssueDocument("u1", "storno")).resolves.toBeUndefined();
      await expect(assertCanIssueDocument("u1", "modify")).resolves.toBeUndefined();
      expect(getAcct).not.toHaveBeenCalled();
    });

    it("fails open when the account row is missing", async () => {
      getAcct.mockResolvedValue(null);
      await expect(assertCanIssueDocument("u1", "invoice")).resolves.toBeUndefined();
    });
  });
});
