// claimFormSubmission / releaseFormSubmission / completeFormSubmission against a mocked @/db.
const mockCalls: string[] = [];
const mockInsertValues = jest.fn();
let mockInsertReturning: unknown[] = [{ id: "x" }];
const mockDeleteWhere = jest.fn();
const mockUpdateSet = jest.fn();

jest.mock("@/db", () => ({
  db: {
    delete: () => ({ where: (...a: unknown[]) => (mockCalls.push("delete"), mockDeleteWhere(...a), Promise.resolve()) }),
    insert: () => ({
      values: (v: unknown) => {
        mockCalls.push("insert");
        mockInsertValues(v);
        return {
          onConflictDoNothing: () => (mockCalls.push("onConflictDoNothing"), { returning: () => Promise.resolve(mockInsertReturning) }),
        };
      },
    }),
    update: () => ({ set: (v: unknown) => (mockCalls.push("update"), mockUpdateSet(v), { where: () => Promise.resolve() }) }),
  },
}));

import { claimFormSubmission, completeFormSubmission, FORM_CLAIM_STALE_MS, releaseFormSubmission, reopenFormSubmission } from "@/lib/assistant/store";

const args = { conversationId: "c1", formId: "f1", content: "[form invoiceDraft submitted] {}", ui: { formSubmit: { formId: "f1", values: {} } } };
beforeEach(() => {
  mockCalls.length = 0;
  jest.clearAllMocks();
  mockInsertReturning = [{ id: "formsub-f1" }];
});

describe("claimFormSubmission", () => {
  it("inserts the claim under the formsub- key with onConflictDoNothing and reports a win", async () => {
    expect(await claimFormSubmission(args)).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ id: "formsub-f1", conversationId: "c1", role: "user", ui: args.ui }));
    expect(mockCalls).toContain("onConflictDoNothing");
  });

  it("reports a loss when the key already exists (nothing returned)", async () => {
    mockInsertReturning = [];
    expect(await claimFormSubmission(args)).toBe(false);
  });

  it("first clears a STALE unfinished claim, then inserts (atomic reclaim)", async () => {
    await claimFormSubmission(args);
    expect(mockCalls.indexOf("delete")).toBeGreaterThanOrEqual(0);
    expect(mockCalls.indexOf("delete")).toBeLessThan(mockCalls.indexOf("insert"));
    expect(FORM_CLAIM_STALE_MS).toBe(120_000);
  });
});

describe("releaseFormSubmission / completeFormSubmission", () => {
  it("release deletes the claim row (only while unfinished)", async () => {
    await releaseFormSubmission("f1");
    expect(mockCalls).toEqual(["delete"]);
  });
  it("complete records the invoice id on the claim", async () => {
    await completeFormSubmission("f1", "inv-9");
    expect(mockCalls).toEqual(["update"]);
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ ui: expect.anything() }));
  });
  it("complete can record a result ref (partner form) instead of an invoice id", async () => {
    await completeFormSubmission("f1", "pend-1", "resultRef");
    expect(mockCalls).toEqual(["update"]);
  });
  it("reopen deletes a completed claim by its ref", async () => {
    await reopenFormSubmission("f1", "pend-1");
    expect(mockCalls).toEqual(["delete"]);
  });
});
