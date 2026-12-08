/** @jest-environment node */
// Every assistant route that spends tokens or writes must use the GLOBAL
// (Postgres-backed) limiter, not the per-instance memory one.
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/assistant/consent", () => ({
  ...jest.requireActual("@/lib/assistant/consent"),
  hasAiConsent: jest.fn(async () => true),
}));
jest.mock("@/lib/api/rate-limit-shared", () => ({ checkRateLimitShared: jest.fn() }));
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(async () => ({ user: { id: "u1", email: "a@b.hu" } })),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (body: unknown, status = 200) => Response.json(body, { status }),
}));
jest.mock("@/lib/assistant/config", () => ({
  isAssistantEnabledFor: jest.fn(() => true),
  assistantRateLimitPerMinute: jest.fn(() => 12),
  assistantDailyTokenBudget: jest.fn(() => 1000),
}));
jest.mock("@/lib/assistant/attachments", () => ({ createAttachment: jest.fn(), getLiveAttachment: jest.fn() }));
jest.mock("@/lib/assistant/run", () => ({ runAssistant: jest.fn() }));
jest.mock("@/lib/assistant/store", () => ({
  appendMessages: jest.fn(),
  createConversation: jest.fn(),
  loadHistory: jest.fn(),
  recentUserMessages: jest.fn(async () => []),
  logAction: jest.fn(),
  recordUsage: jest.fn(),
  tokensUsedToday: jest.fn(),
  deleteConversation: jest.fn(async () => true),
  getConversation: jest.fn(),
  renameConversation: jest.fn(),
}));
jest.mock("@/lib/assistant/confirm", () => ({ cancelPendingAction: jest.fn(), confirmPendingAction: jest.fn() }));
jest.mock("@/lib/assistant/confirm-event", () => ({ ...jest.requireActual("@/lib/assistant/event-line"), countTrailingEvents: jest.fn(() => 0), resolveConfirmEvent: jest.fn() }));
jest.mock("@/lib/api/resolve-id-param", () => ({ resolveIdParam: jest.fn(async () => "c1") }));

import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { POST as chatPost } from "@/app/api/assistant/chat+api";
import { POST as attachmentPost } from "@/app/api/assistant/attachment+api";
import { POST as confirmPost } from "@/app/api/assistant/confirm+api";
import { DELETE as convDelete, PATCH as convPatch } from "@/app/api/assistant/conversations/[id]+api";

const limiter = checkRateLimitShared as jest.Mock;
const req = (body = "not json") =>
  new Request("http://x/api", { method: "POST", body, headers: { "content-type": "application/json" } });

const routes: [string, () => Promise<Response>, string, number, string][] = [
  ["chat", () => chatPost(req()), "assistant:u1", 12, "Too many requests. Try again shortly."],
  ["attachment", () => attachmentPost(req()), "assistant:u1", 12, "Too many requests. Try again shortly."],
  ["confirm", () => confirmPost(req()), "assistant-confirm:u1", 30, "Too many requests."],
  ["conversation PATCH", () => convPatch(req(), { id: "c1" }), "assistant:u1", 12, "Too many requests."],
  ["conversation DELETE", () => convDelete(req(), { id: "c1" }), "assistant:u1", 12, "Too many requests."],
];

describe.each(routes)("%s uses the shared limiter", (_name, call, key, max, message) => {
  beforeEach(() => limiter.mockReset());

  it("answers 429 rate_limited with Retry-After when the shared limit blocks", async () => {
    limiter.mockResolvedValue({ allowed: false, retryAfterSeconds: 17 });
    const res = await call();
    expect(limiter).toHaveBeenCalledWith(key, max, 60_000);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("17");
    expect(await res.json()).toEqual({ error: message, code: "rate_limited" });
  });

  it("proceeds past the limit when allowed", async () => {
    limiter.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    const res = await call();
    expect(limiter).toHaveBeenCalledWith(key, max, 60_000);
    expect(res.status).not.toBe(429);
  });
});
