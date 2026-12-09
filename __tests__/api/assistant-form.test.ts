// POST /api/assistant/form: HTTP gates only; the submit logic is mocked (it has its own tests).
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/assistant/consent", () => ({
  ...jest.requireActual("@/lib/assistant/consent"),
  hasAiConsent: jest.fn(async () => true),
}));
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/assistant/form-submit", () => ({ submitAssistantForm: jest.fn() }));

import { POST } from "@/app/api/assistant/form+api";
import { requireSession } from "@/lib/api/session";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { submitAssistantForm } from "@/lib/assistant/form-submit";

import { hasAiConsent } from "@/lib/assistant/consent";

const mockSession = requireSession as jest.Mock;
const mockSubmit = submitAssistantForm as jest.Mock;
const ENV = ["ASSISTANT_ENABLED", "ASSISTANT_ALLOWED_ACCOUNTS", "ASSISTANT_RATE_LIMIT_PER_MINUTE"];
const saved: Record<string, string | undefined> = {};
const post = (body: unknown) => POST(new Request("http://localhost/api/assistant/form", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const ok = { conversationId: "c1", formId: "f1", values: { a: 1 } };

beforeEach(() => {
  jest.clearAllMocks();
  resetRateLimitsForTests();
  for (const k of ENV) saved[k] = process.env[k];
  process.env.ASSISTANT_ENABLED = "true";
  process.env.ASSISTANT_ALLOWED_ACCOUNTS = "acc-1";
  mockSession.mockResolvedValue({ user: { id: "acc-1", email: "a@b.hu" }, scope: { actorId: "me" } });
});
afterEach(() => {
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});

describe("POST /api/assistant/form", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await post(ok)).status).toBe(401);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("404 when the assistant is off for the account", async () => {
    delete process.env.ASSISTANT_ENABLED;
    expect((await post(ok)).status).toBe(404);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("429 once the chat rate limit is used up (same limiter as chat)", async () => {
    process.env.ASSISTANT_RATE_LIMIT_PER_MINUTE = "1";
    mockSubmit.mockResolvedValue({ ok: true, duplicate: false, notice: "formDraftCreated", cards: [], invoiceId: "i" });
    expect((await post(ok)).status).toBe(200);
    expect((await post(ok)).status).toBe(429);
  });

  it("413 when the body is larger than 64 KB (declared or actual), and nothing is submitted", async () => {
    const big = { ...ok, values: { pad: "x".repeat(70_000) } };
    expect((await post(big)).status).toBe(413);
    const declared = await POST(new Request("http://localhost/api/assistant/form", { method: "POST", headers: { "content-length": "999999" }, body: JSON.stringify(ok) }));
    expect(declared.status).toBe(413);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("400 on bad JSON or missing ids", async () => {
    expect((await post("{")).status).toBe(400);
    expect((await post({ formId: "f1", values: {} })).status).toBe(400);
    expect((await post({ conversationId: "c1", values: {} })).status).toBe(400);
    expect((await post({ conversationId: 5, formId: "f1", values: {} })).status).toBe(400);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("submits for the SESSION account and actor, ignoring any userId in the body", async () => {
    mockSubmit.mockResolvedValue({ ok: true, duplicate: false, notice: "formDraftCreated", cards: [{ type: "draft", id: "i1" }], invoiceId: "i1" });
    const res = await post({ ...ok, userId: "victim" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conversationId: "c1", notice: "formDraftCreated", cards: [{ type: "draft", id: "i1" }], duplicate: false });
    expect(mockSubmit).toHaveBeenCalledWith({ userId: "acc-1", actorId: "me", conversationId: "c1", formId: "f1", values: { a: 1 } });
  });

  it("passes the session role on (the partner form runs create_partner under the chat's rule) and the notice name back", async () => {
    mockSession.mockResolvedValue({ user: { id: "acc-1", email: "a@b.hu", role: "accountant" }, scope: { actorId: "me" } });
    mockSubmit.mockResolvedValue({ ok: true, duplicate: false, notice: "formPartnerExists", cards: [], noticeName: "Nagy Péter" });
    const res = await post(ok);
    expect(mockSubmit).toHaveBeenCalledWith(expect.objectContaining({ role: "accountant" }));
    expect(await res.json()).toMatchObject({ notice: "formPartnerExists", noticeName: "Nagy Péter", cards: [] });
  });

  it("a repeated submit answers 200 with the same draft and the duplicate flag", async () => {
    mockSubmit.mockResolvedValue({ ok: true, duplicate: true, notice: "formDraftCreated", cards: [{ type: "draft", id: "i1" }], invoiceId: "i1" });
    const body = await (await post(ok)).json();
    expect(body).toMatchObject({ duplicate: true, cards: [{ id: "i1" }] });
  });

  it("422 carries the same {path, code} list the client validator produces", async () => {
    mockSubmit.mockResolvedValue({ ok: false, code: "invalid", errors: [{ path: "dueDate", code: "beforeIssue" }] });
    const res = await post(ok);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "invalid", errors: [{ path: "dueDate", code: "beforeIssue" }] });
  });

  it("404 for an unknown conversation or form, 409 while another submit is running", async () => {
    mockSubmit.mockResolvedValue({ ok: false, code: "not_found" });
    expect((await post(ok)).status).toBe(404);
    mockSubmit.mockResolvedValue({ ok: false, code: "in_progress" });
    expect((await post(ok)).status).toBe(409);
  });

  it("500 with a generic message on an unexpected failure, without leaking the detail", async () => {
    mockSubmit.mockRejectedValue(new Error("secret db detail"));
    const res = await post(ok);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});

describe("AI consent gate (App Store 5.1.2(i))", () => {
  it("403 ai_consent_required before anything is processed", async () => {
    (hasAiConsent as jest.Mock).mockResolvedValueOnce(false);
    const res = await post(ok);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "ai_consent_required" });
    expect(mockSubmit).not.toHaveBeenCalled();
  });
});
