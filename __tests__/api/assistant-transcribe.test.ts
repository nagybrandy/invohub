// POST /api/assistant/transcribe: session -> flag/allow-list (404) -> stt rate limit ->
// type allow-list -> size cap -> daily token budget -> transcription. Nothing is stored but
// the usage ledger and a metadata-only audit row.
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
jest.mock("@/lib/api/rate-limit-shared", () => {
  const { checkRateLimit } = jest.requireActual("@/lib/api/rate-limit");
  return { checkRateLimitShared: jest.fn(async (key: string, limit: number, windowMs: number) => checkRateLimit(key, limit, windowMs)) };
});
jest.mock("@/lib/assistant/store", () => ({
  tokensUsedToday: jest.fn(),
  recordUsage: jest.fn(),
  logAction: jest.fn(),
  appendMessages: jest.fn(),
}));
jest.mock("@/lib/assistant/transcribe", () => ({
  ...jest.requireActual("@/lib/assistant/transcribe"),
  transcribeAudio: jest.fn(),
}));

import { POST } from "@/app/api/assistant/transcribe+api";
import { requireSession } from "@/lib/api/session";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { AssistantUnavailableError } from "@/lib/assistant/openai-client";
import { appendMessages, logAction, recordUsage, tokensUsedToday } from "@/lib/assistant/store";
import { TRANSCRIBE_MAX_BYTES, transcribeAudio } from "@/lib/assistant/transcribe";
import { hasAiConsent } from "@/lib/assistant/consent";

const mockSession = requireSession as jest.Mock;
const mockTranscribe = transcribeAudio as jest.Mock;
const mockUsed = tokensUsedToday as jest.Mock;

const AUDIO = new Uint8Array(2048).fill(7);
function post(body: BodyInit | null = AUDIO, { type = "audio/webm;codecs=opus", query = "?lang=hu&durationMs=4200", headers = {} as Record<string, string> } = {}) {
  return POST(
    new Request(`http://localhost/api/assistant/transcribe${query}`, {
      method: "POST",
      body,
      headers: { ...(type ? { "Content-Type": type } : {}), ...headers },
    }),
  );
}

const ENV = ["ASSISTANT_ENABLED", "ASSISTANT_ALLOWED_ACCOUNTS", "ASSISTANT_DAILY_TOKEN_BUDGET", "ASSISTANT_STT_RATE_LIMIT_PER_MINUTE"];
const saved: Record<string, string | undefined> = {};
let errorSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  resetRateLimitsForTests();
  for (const k of ENV) saved[k] = process.env[k];
  process.env.ASSISTANT_ENABLED = "true";
  process.env.ASSISTANT_ALLOWED_ACCOUNTS = "acc-1";
  delete process.env.ASSISTANT_STT_RATE_LIMIT_PER_MINUTE;
  mockSession.mockResolvedValue({ user: { id: "acc-1", email: "a@b.hu" } });
  mockUsed.mockResolvedValue(0);
  mockTranscribe.mockResolvedValue({ text: "Csinálj egy számlát Nagy Bendegúznak", usage: { promptTokens: 30, completionTokens: 8 } });
  errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errorSpy.mockRestore();
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("AI consent gate (App Store 5.1.2(i))", () => {
  it("403 ai_consent_required and no audio reaches the provider without consent", async () => {
    (hasAiConsent as jest.Mock).mockResolvedValueOnce(false);
    const res = await post();
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "ai_consent_required" });
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("checks the person acting, not the billing account they act in", async () => {
    mockSession.mockResolvedValue({ user: { id: "acc-1" }, scope: { actorId: "person-7" } });
    await post();
    expect(hasAiConsent).toHaveBeenCalledWith("person-7");
  });
});

describe("POST /api/assistant/transcribe", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await post()).status).toBe(401);
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("404 when the flag is off or the account is not allow-listed", async () => {
    delete process.env.ASSISTANT_ENABLED;
    expect((await post()).status).toBe(404);
    process.env.ASSISTANT_ENABLED = "true";
    mockSession.mockResolvedValue({ user: { id: "acc-9" } });
    expect((await post()).status).toBe(404);
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("uses its own bucket at 6 per minute per account", async () => {
    for (let i = 0; i < 6; i++) expect((await post()).status).toBe(200);
    const res = await post();
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("rate_limited");
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(checkRateLimitShared).toHaveBeenCalledWith("assistant-stt:acc-1", 6, 60_000);
    expect(mockTranscribe).toHaveBeenCalledTimes(6);
  });

  it("429 token_budget once the daily budget is used up", async () => {
    process.env.ASSISTANT_DAILY_TOKEN_BUDGET = "100";
    mockUsed.mockResolvedValue(100);
    const res = await post();
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("token_budget");
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("415 for a type outside the audio allow-list", async () => {
    for (const type of ["application/json", "video/webm", "image/png", ""]) {
      const res = await post(AUDIO, { type });
      expect(res.status).toBe(415);
      expect((await res.json()).code).toBe("unsupportedType");
    }
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("413 when the declared length is over the cap", async () => {
    const res = await post(AUDIO, { headers: { "Content-Length": String(TRANSCRIBE_MAX_BYTES + 1) } });
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("tooLarge");
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("413 when the actual body is over the cap", async () => {
    const res = await post(new Uint8Array(TRANSCRIBE_MAX_BYTES + 10));
    expect(res.status).toBe(413);
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("400 for an empty body", async () => {
    const res = await post(new Uint8Array(0));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("empty");
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("returns only the text, records usage, and audits bytes + duration only", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Csinálj egy számlát Nagy Bendegúznak" });

    const call = mockTranscribe.mock.calls[0][0];
    expect(call.mime).toBe("audio/webm");
    expect(call.language).toBe("hu");
    expect(call.audio.byteLength).toBe(AUDIO.byteLength);

    expect(recordUsage).toHaveBeenCalledWith("acc-1", { promptTokens: 30, completionTokens: 8 });
    expect(logAction).toHaveBeenCalledTimes(1);
    const entry = (logAction as jest.Mock).mock.calls[0][0];
    expect(entry).toMatchObject({ userId: "acc-1", tool: "transcribe", outcome: "ok", input: { bytes: 2048, durationMs: 4200 } });
    expect(JSON.stringify(entry)).not.toContain("Bendegúz");
    // No conversation message is written: the text only goes back to the composer.
    expect(appendMessages).not.toHaveBeenCalled();
  });

  it("clamps a nonsense duration and ignores a userId in the query", async () => {
    await post(AUDIO, { query: "?lang=hu&durationMs=99999999&userId=acc-2" });
    const entry = (logAction as jest.Mock).mock.calls[0][0];
    expect(entry.userId).toBe("acc-1");
    expect(entry.input.durationMs).toBeLessThanOrEqual(60_000);
    await post(AUDIO, { query: "?durationMs=abc" });
    expect((logAction as jest.Mock).mock.calls[1][0].input.durationMs).toBeNull();
  });

  it("503 when the transcription service is not configured", async () => {
    mockTranscribe.mockRejectedValue(new AssistantUnavailableError());
    const res = await post();
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("unavailable");
  });

  it("502 on a provider failure; neither the audio nor any text reaches the log", async () => {
    mockTranscribe.mockRejectedValue(new Error("OpenAI transcription failed (500)."));
    const res = await post();
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("failed");
    expect(recordUsage).not.toHaveBeenCalled();
    expect((logAction as jest.Mock).mock.calls[0][0]).toMatchObject({ outcome: "error", input: { bytes: 2048 } });
  });
});
