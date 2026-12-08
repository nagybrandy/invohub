// POST /api/assistant/attachment: session -> flag/allow-list (404) -> rate limit -> size cap -> logo validator.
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
jest.mock("@/lib/assistant/attachments", () => ({ createAttachment: jest.fn() }));

import { POST } from "@/app/api/assistant/attachment+api";
import { requireSession } from "@/lib/api/session";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { createAttachment } from "@/lib/assistant/attachments";

import { hasAiConsent } from "@/lib/assistant/consent";

const mockSession = requireSession as jest.Mock;
const mockCreate = createAttachment as jest.Mock;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://localhost/api/assistant/attachment", { method: "POST", body: JSON.stringify(body), headers }));

const ENV = ["ASSISTANT_ENABLED", "ASSISTANT_ALLOWED_ACCOUNTS", "ASSISTANT_RATE_LIMIT_PER_MINUTE"];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  jest.clearAllMocks();
  resetRateLimitsForTests();
  for (const k of ENV) saved[k] = process.env[k];
  process.env.ASSISTANT_ENABLED = "true";
  process.env.ASSISTANT_ALLOWED_ACCOUNTS = "acc-1";
  mockSession.mockResolvedValue({ user: { id: "acc-1", email: "a@b.hu" } });
  mockCreate.mockResolvedValue({ id: "att-1", mime: "image/png", size: PNG.length });
});
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("POST /api/assistant/attachment", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await post({ base64: PNG.toString("base64") })).status).toBe(401);
  });

  it("404 (same as chat) when the flag is off or the account is not allow-listed (test case 21)", async () => {
    delete process.env.ASSISTANT_ENABLED;
    expect((await post({ base64: PNG.toString("base64") })).status).toBe(404);
    process.env.ASSISTANT_ENABLED = "true";
    mockSession.mockResolvedValue({ user: { id: "acc-9" } });
    expect((await post({ base64: PNG.toString("base64") })).status).toBe(404);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("rate limits on the assistant bucket", async () => {
    process.env.ASSISTANT_RATE_LIMIT_PER_MINUTE = "1";
    expect((await post({ base64: PNG.toString("base64") })).status).toBe(200);
    expect((await post({ base64: PNG.toString("base64") })).status).toBe(429);
  });

  it("stores a valid PNG for the session account and returns only id, mime and size", async () => {
    const res = await post({ base64: PNG.toString("base64") });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ attachment: { id: "att-1", mime: "image/png", size: PNG.length } });
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ userId: "acc-1", mime: "image/png" }));
  });

  it("ignores a userId in the body", async () => {
    await post({ base64: PNG.toString("base64"), userId: "acc-2" });
    expect(mockCreate.mock.calls[0][0].userId).toBe("acc-1");
  });

  it("413 over the size cap, before decoding", async () => {
    const res = await post({ base64: "A".repeat(800_000) });
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("tooLarge");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("415 for an unsupported type, 415 unsafeSvg for a script SVG, 400 for empty; nothing is stored", async () => {
    expect((await post({ base64: Buffer.from("hello world").toString("base64") })).status).toBe(415);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString("base64");
    const res = await post({ base64: svg });
    expect(res.status).toBe(415);
    expect((await res.json()).code).toBe("unsafeSvg");
    expect((await post({ base64: "" })).status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe("AI consent gate (App Store 5.1.2(i))", () => {
  it("403 ai_consent_required before anything is processed", async () => {
    (hasAiConsent as jest.Mock).mockResolvedValueOnce(false);
    const res = await post({ base64: PNG.toString("base64") });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "ai_consent_required" });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
