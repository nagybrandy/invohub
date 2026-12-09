// Saved chats API: session- and flag-gated, scoped to the session account and
// actor, 404 for anything that is not this account's. The store is mocked.
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/assistant/store", () => ({
  listConversations: jest.fn(),
  getConversation: jest.fn(),
  renameConversation: jest.fn(),
  deleteConversation: jest.fn(),
}));

import { GET as LIST } from "@/app/api/assistant/conversations+api";
import { DELETE, GET, PATCH } from "@/app/api/assistant/conversations/[id]+api";
import { requireSession } from "@/lib/api/session";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import * as store from "@/lib/assistant/store";

const mockSession = requireSession as jest.Mock;
const mockStore = store as jest.Mocked<typeof store>;
const ENV_KEYS = ["ASSISTANT_ENABLED", "ASSISTANT_ALLOWED_ACCOUNTS"];
const saved: Record<string, string | undefined> = {};

const url = (id = "c1") => `http://localhost/api/assistant/conversations/${id}`;
const params = (id = "c1") => ({ id });
const patch = (body: unknown, id = "c1") =>
  PATCH(new Request(url(id), { method: "PATCH", body: JSON.stringify(body) }), params(id));

beforeEach(() => {
  jest.clearAllMocks();
  resetRateLimitsForTests();
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env.ASSISTANT_ENABLED = "true";
  process.env.ASSISTANT_ALLOWED_ACCOUNTS = "acc-1";
  mockSession.mockResolvedValue({ user: { id: "acc-1" }, scope: { actorId: "actor-1" } });
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("GET /api/assistant/conversations", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await LIST(new Request("http://localhost/api/assistant/conversations"))).status).toBe(401);
  });

  it("404 when the assistant is off", async () => {
    delete process.env.ASSISTANT_ENABLED;
    expect((await LIST(new Request("http://localhost/api/assistant/conversations"))).status).toBe(404);
    expect(mockStore.listConversations).not.toHaveBeenCalled();
  });

  it("lists with the session account and actor, never anything from the request", async () => {
    mockStore.listConversations.mockResolvedValue([{ id: "c1", title: "Egy", updatedAt: new Date("2026-12-05T10:00:00Z") }]);
    const res = await LIST(new Request("http://localhost/api/assistant/conversations?userId=victim"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conversations: [{ id: "c1", title: "Egy", updatedAt: "2026-12-05T10:00:00.000Z" }] });
    expect(mockStore.listConversations).toHaveBeenCalledWith("acc-1", "actor-1");
  });
});

describe("GET /api/assistant/conversations/:id", () => {
  it("404 for another account's conversation", async () => {
    mockStore.getConversation.mockResolvedValue(null);
    const res = await GET(new Request(url("c-foreign")), params("c-foreign"));
    expect(res.status).toBe(404);
    expect(mockStore.getConversation).toHaveBeenCalledWith("c-foreign", "acc-1", "actor-1");
  });

  it("returns the messages of an owned chat", async () => {
    mockStore.getConversation.mockResolvedValue({
      id: "c1",
      title: "T",
      messages: [{ role: "user", content: "hi", ui: null, createdAt: new Date("2026-12-05T10:00:00Z") }],
    });
    const json = await (await GET(new Request(url()), params())).json();
    expect(json.conversation.messages[0]).toMatchObject({ role: "user", content: "hi" });
  });

  it("404 when the assistant is off", async () => {
    delete process.env.ASSISTANT_ENABLED;
    expect((await GET(new Request(url()), params())).status).toBe(404);
    expect(mockStore.getConversation).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/assistant/conversations/:id", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await patch({ title: "x" })).status).toBe(401);
  });

  it("renames within the account and actor", async () => {
    mockStore.renameConversation.mockResolvedValue(true);
    const res = await patch({ title: "  Új név " });
    expect(res.status).toBe(200);
    expect(mockStore.renameConversation).toHaveBeenCalledWith("c1", "acc-1", "actor-1", "Új név");
  });

  it("404 for another account's conversation", async () => {
    mockStore.renameConversation.mockResolvedValue(false);
    expect((await patch({ title: "x" }, "c-foreign")).status).toBe(404);
  });

  it("400 for an empty or 81-character title", async () => {
    expect((await patch({ title: "   " })).status).toBe(400);
    expect((await patch({ title: "x".repeat(81) })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect(mockStore.renameConversation).not.toHaveBeenCalled();
  });

  it("redacts a secret typed into the title", async () => {
    mockStore.renameConversation.mockResolvedValue(true);
    await patch({ title: "jelszavam: hunter2hunter2" });
    expect(mockStore.renameConversation.mock.calls[0][3]).not.toContain("hunter2hunter2");
  });
});

describe("DELETE /api/assistant/conversations/:id", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await DELETE(new Request(url(), { method: "DELETE" }), params())).status).toBe(401);
  });

  it("404 for another account's conversation", async () => {
    mockStore.deleteConversation.mockResolvedValue(false);
    expect((await DELETE(new Request(url("c-foreign"), { method: "DELETE" }), params("c-foreign"))).status).toBe(404);
    expect(mockStore.deleteConversation).toHaveBeenCalledWith("c-foreign", "acc-1", "actor-1");
  });

  it("hard-deletes an owned chat", async () => {
    mockStore.deleteConversation.mockResolvedValue(true);
    const res = await DELETE(new Request(url(), { method: "DELETE" }), params());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });
  });
});
