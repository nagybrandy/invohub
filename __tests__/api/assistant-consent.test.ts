// __tests__/api/assistant-consent.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/assistant/consent", () => ({
  aiConsentPersonId: (s: { user: { id: string }; scope?: { actorId?: string } }) => s.scope?.actorId ?? s.user.id,
  setAiConsent: jest.fn(),
}));

import { track } from "@/lib/analytics/track";
import { POST } from "@/app/api/assistant/consent+api";
import { requireSession } from "@/lib/api/session";
import { setAiConsent } from "@/lib/assistant/consent";

const mockSession = requireSession as jest.Mock;
const post = (body: unknown) =>
  POST(new Request("http://localhost/api/assistant/consent", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

const saved = { e: process.env.ASSISTANT_ENABLED, a: process.env.ASSISTANT_ALLOWED_ACCOUNTS };
beforeEach(() => {
  jest.clearAllMocks();
  process.env.ASSISTANT_ENABLED = "true";
  process.env.ASSISTANT_ALLOWED_ACCOUNTS = "acc-1";
  mockSession.mockResolvedValue({ user: { id: "acc-1" } });
});
afterAll(() => {
  process.env.ASSISTANT_ENABLED = saved.e;
  process.env.ASSISTANT_ALLOWED_ACCOUNTS = saved.a;
});

describe("POST /api/assistant/consent", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await post({ agree: true })).status).toBe(401);
  });

  it("404 when the assistant is off for this person", async () => {
    process.env.ASSISTANT_ALLOWED_ACCOUNTS = "someone-else";
    expect((await post({ agree: true })).status).toBe(404);
    expect(setAiConsent).not.toHaveBeenCalled();
  });

  it("400 unless agree is a boolean", async () => {
    expect((await post({ agree: "yes" })).status).toBe(400);
    expect((await post("{")).status).toBe(400);
  });

  it("records agreement and withdrawal for the person acting", async () => {
    mockSession.mockResolvedValue({ user: { id: "acc-1" }, scope: { actorId: "person-7" } });
    expect(await (await post({ agree: true })).json()).toEqual({ consented: true });
    expect(setAiConsent).toHaveBeenLastCalledWith("person-7", true);
    await post({ agree: false });
    expect(setAiConsent).toHaveBeenLastCalledWith("person-7", false);
  });

  it("records ai_consent_given for the person acting, only on agreement", async () => {
    mockSession.mockResolvedValue({ user: { id: "acc-1" }, scope: { actorId: "person-7" } });
    (track as jest.Mock).mockClear();
    await post({ agree: false });
    expect(track).not.toHaveBeenCalled();
    await post({ agree: true });
    expect(track).toHaveBeenCalledWith("ai_consent_given", { userId: "person-7", accountId: "acc-1" });
  });
});
