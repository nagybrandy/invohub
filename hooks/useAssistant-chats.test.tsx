// Saved chats in the hooks: open a stored chat, keep sending into it, FAQ fields on answers,
// the deleted-elsewhere path, and the conversation list (list, rename, delete).
import TestRenderer, { act } from "react-test-renderer";
import { useAssistant } from "@/hooks/useAssistant";
import { useAssistantConversations } from "@/hooks/useAssistantConversations";

const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

function render<T>(hook: () => T) {
  const ref: { current: T | null } = { current: null };
  function Probe() {
    ref.current = hook();
    return null;
  }
  act(() => {
    TestRenderer.create(<Probe />);
  });
  return ref as { current: T };
}

beforeEach(() => jest.clearAllMocks());

const SOURCE = { id: "faq-x", question: "Q?", url: "https://digitalconto.hu/faq/#faq-x", sectionTitle: "S", fetchedAt: "2026-12-05T12:00:00Z" };

describe("useAssistant saved chats", () => {
  it("open(id) loads the stored messages with cards, tool trail, sources and disclaimer", async () => {
    mockApiFetch.mockResolvedValueOnce({
      conversation: {
        id: "c9",
        title: "Árfolyam",
        messages: [
          { role: "user", content: "árfolyam?", ui: null, createdAt: "2026-12-05T10:00:00.000Z" },
          { role: "assistant", content: "MNB.", ui: { toolsUsed: ["list_invoices"], sources: [SOURCE], disclaimer: "tax", cards: [{ type: "draft", id: "i1" }] }, createdAt: "2026-12-05T10:00:01.000Z" },
        ],
      },
    });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.open("c9");
    });
    expect(mockApiFetch.mock.calls[0][0]).toBe("/api/assistant/conversations/c9");
    expect(h.current.conversationId).toBe("c9");
    expect(h.current.title).toBe("Árfolyam");
    expect(h.current.messages[0]).toEqual({ role: "user", content: "árfolyam?" });
    expect(h.current.messages[1]).toEqual({
      role: "assistant",
      content: "MNB.",
      cards: [{ type: "draft", id: "i1" }],
      toolsUsed: ["list_invoices"],
      sources: [SOURCE],
      disclaimer: "tax",
    });
  });

  it("open(id) restores confirm cards by their stored status: only a still-pending one keeps live buttons", async () => {
    const card = (id: string) => ({ type: "confirm", pendingId: id });
    mockApiFetch.mockResolvedValueOnce({
      conversation: {
        id: "c9",
        title: "T",
        pending: { p1: "pending", p2: "confirmed", p3: "cancelled", p4: "expired" },
        messages: [{ role: "assistant", content: "", ui: { cards: ["p1", "p2", "p3", "p4", "p5"].map(card) }, createdAt: "2026-12-05T10:00:00.000Z" }],
      },
    });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.open("c9");
    });
    expect(h.current.actions.p1).toBeUndefined();
    expect(h.current.actions.p2).toMatchObject({ status: "done" });
    expect(h.current.actions.p3).toMatchObject({ status: "cancelled" });
    expect(h.current.actions.p4).toMatchObject({ status: "error", code: "expired" });
    expect(h.current.actions.p5).toMatchObject({ status: "error", code: "not_pending" });
  });

  it("a message sent after open(id) continues that conversation", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversation: { id: "c9", title: "T", messages: [] } });
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c9", reply: "ok", sources: [] });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.open("c9");
    });
    await act(async () => {
      await h.current.send("tovább");
    });
    expect(JSON.parse(mockApiFetch.mock.calls[1][1].body)).toEqual({ message: "tovább", conversationId: "c9" });
  });

  it("reset() starts a new conversation: the next message carries no conversation id", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "a" });
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c2", reply: "b" });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("egy");
    });
    act(() => h.current.reset());
    expect(h.current.conversationId).toBeUndefined();
    await act(async () => {
      await h.current.send("kettő");
    });
    expect(JSON.parse(mockApiFetch.mock.calls[1][1].body)).toEqual({ message: "kettő" });
  });

  it("keeps sources, disclaimer and a fixed notice from the answer", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "MNB.", sources: [SOURCE], disclaimer: "tax" });
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "", sources: [], notice: "noMatch" });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("q1");
    });
    await act(async () => {
      await h.current.send("q2");
    });
    expect(h.current.messages[1]).toMatchObject({ sources: [SOURCE], disclaimer: "tax" });
    expect(h.current.messages[3]).toEqual({ role: "assistant", content: "", notice: "noMatch" });
  });

  it("reports the saved title once, via onSaved, after the first answer", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "a", title: "Első kérdés" });
    const onSaved = jest.fn();
    const h = render(() => useAssistant({ onSaved }));
    await act(async () => {
      await h.current.send("Első kérdés");
    });
    expect(onSaved).toHaveBeenCalledWith({ conversationId: "c1", title: "Első kérdés" });
    expect(h.current.title).toBe("Első kérdés");
  });

  it("a 404 on send means the chat was deleted elsewhere: starts a new one and says so", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversation: { id: "c9", title: "T", messages: [] } });
    mockApiFetch.mockRejectedValueOnce(Object.assign(new Error("Conversation not found."), { status: 404 }));
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.open("c9");
    });
    await act(async () => {
      await h.current.send("hello");
    });
    expect(h.current.error).toBe("conversation_gone");
    expect(h.current.conversationId).toBeUndefined();
  });

  it("open(id) of a chat that no longer exists reports conversation_gone", async () => {
    mockApiFetch.mockRejectedValueOnce(Object.assign(new Error("Not found"), { status: 404 }));
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.open("c-gone");
    });
    expect(h.current.error).toBe("conversation_gone");
    expect(h.current.messages).toEqual([]);
  });
});

describe("useAssistantConversations", () => {
  const LIST = { conversations: [{ id: "c1", title: "Egy", updatedAt: "2026-12-05T10:00:00.000Z" }, { id: "c2", title: null, updatedAt: "2026-12-04T10:00:00.000Z" }] };

  it("loads the list on mount (only when enabled)", async () => {
    mockApiFetch.mockResolvedValueOnce(LIST);
    const h = render(() => useAssistantConversations(true));
    await act(async () => {});
    expect(mockApiFetch.mock.calls[0][0]).toBe("/api/assistant/conversations");
    expect(h.current.conversations.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(h.current.conversations[0].updatedAt).toBeInstanceOf(Date);

    mockApiFetch.mockClear();
    render(() => useAssistantConversations(false));
    await act(async () => {});
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it("rename sends PATCH and updates the row without a refetch", async () => {
    mockApiFetch.mockResolvedValueOnce(LIST);
    const h = render(() => useAssistantConversations(true));
    await act(async () => {});
    mockApiFetch.mockResolvedValueOnce({ renamed: true, title: "Új" });
    await act(async () => {
      await h.current.rename("c1", "Új");
    });
    expect(mockApiFetch.mock.calls[1][0]).toBe("/api/assistant/conversations/c1");
    expect(mockApiFetch.mock.calls[1][1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ title: "Új" }) });
    expect(h.current.conversations[0].title).toBe("Új");
  });

  it("remove sends DELETE and drops the row", async () => {
    mockApiFetch.mockResolvedValueOnce(LIST);
    const h = render(() => useAssistantConversations(true));
    await act(async () => {});
    mockApiFetch.mockResolvedValueOnce({ deleted: true });
    await act(async () => {
      await h.current.remove("c1");
    });
    expect(mockApiFetch.mock.calls[1][1]).toMatchObject({ method: "DELETE" });
    expect(h.current.conversations.map((c) => c.id)).toEqual(["c2"]);
  });

  it("refresh reloads the list", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversations: [] });
    const h = render(() => useAssistantConversations(true));
    await act(async () => {});
    mockApiFetch.mockResolvedValueOnce(LIST);
    await act(async () => {
      await h.current.refresh();
    });
    expect(h.current.conversations).toHaveLength(2);
  });

  it("a failed delete keeps the row and rethrows so the UI can say so", async () => {
    mockApiFetch.mockResolvedValueOnce(LIST);
    const h = render(() => useAssistantConversations(true));
    await act(async () => {});
    mockApiFetch.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await expect(h.current.remove("c1")).rejects.toThrow("boom");
    });
    expect(h.current.conversations).toHaveLength(2);
  });
});
