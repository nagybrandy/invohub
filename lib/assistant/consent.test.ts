// lib/assistant/consent.test.ts
const mockSelect = jest.fn();
const mockUpdate = jest.fn();
jest.mock("@/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: () => mockSelect() }) }) }),
    update: () => ({ set: (v: unknown) => ({ where: () => mockUpdate(v) }) }),
  },
}));

import { aiConsentPersonId, aiConsentRequiredResponse, hasAiConsent, setAiConsent } from "./consent";

beforeEach(() => jest.clearAllMocks());

describe("aiConsentPersonId", () => {
  it("is the signed-in person, also when they act in someone else's account", () => {
    expect(aiConsentPersonId({ user: { id: "acc-1" } })).toBe("acc-1");
    expect(aiConsentPersonId({ user: { id: "acc-1" }, scope: { actorId: "person-2" } })).toBe("person-2");
  });
});

describe("hasAiConsent", () => {
  it("is true only when the person has a consent timestamp", async () => {
    mockSelect.mockResolvedValueOnce([{ aiConsentAt: new Date() }]);
    await expect(hasAiConsent("u1")).resolves.toBe(true);
    mockSelect.mockResolvedValueOnce([{ aiConsentAt: null }]);
    await expect(hasAiConsent("u1")).resolves.toBe(false);
    mockSelect.mockResolvedValueOnce([]);
    await expect(hasAiConsent("u1")).resolves.toBe(false);
  });
});

describe("setAiConsent", () => {
  it("stores the time on agree and clears it on withdraw", async () => {
    const now = new Date("2026-12-08T10:00:00Z");
    await setAiConsent("u1", true, now);
    expect(mockUpdate).toHaveBeenLastCalledWith({ aiConsentAt: now });
    await setAiConsent("u1", false);
    expect(mockUpdate).toHaveBeenLastCalledWith({ aiConsentAt: null });
  });
});

describe("aiConsentRequiredResponse", () => {
  it("is a 403 with a machine-readable code", async () => {
    const res = aiConsentRequiredResponse();
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ code: "ai_consent_required" });
  });
});
