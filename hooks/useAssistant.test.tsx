import TestRenderer, { act } from "react-test-renderer";
import { useAssistant, useAssistantAvailable } from "@/hooks/useAssistant";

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

describe("useAssistantAvailable", () => {
  it("is false until the server says enabled, and false when the call fails", async () => {
    mockApiFetch.mockResolvedValueOnce({ enabled: true });
    const on = render(() => useAssistantAvailable());
    expect(on.current).toBe(false);
    await act(async () => {});
    expect(on.current).toBe(true);

    mockApiFetch.mockRejectedValueOnce(new Error("x"));
    const off = render(() => useAssistantAvailable());
    await act(async () => {});
    expect(off.current).toBe(false);
  });
});

describe("useAssistant", () => {
  it("appends the user message, then the reply, and keeps the conversation id", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "Szia!" });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("hello");
    });
    expect(h.current.messages).toEqual([
      { role: "user", content: "hello" },
      { role: "assistant", content: "Szia!" },
    ]);
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "Igen" });
    await act(async () => {
      await h.current.send("még");
    });
    const body = JSON.parse(mockApiFetch.mock.calls[1][1].body);
    expect(body).toEqual({ message: "még", conversationId: "c1" });
  });

  it("surfaces an error code and does not add a reply on failure", async () => {
    mockApiFetch.mockRejectedValueOnce(Object.assign(new Error("slow"), { status: 429, code: "token_budget" }));
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("hello");
    });
    expect(h.current.error).toBe("token_budget");
    expect(h.current.messages).toEqual([{ role: "user", content: "hello" }]);
    expect(h.current.sending).toBe(false);
  });

  it("keeps the cards the server sent on the assistant message", async () => {
    const card = { type: "draft", id: "inv-1" };
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "Kész", cards: [card] });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("csinálj számlát");
    });
    expect(h.current.messages[1]).toEqual({ role: "assistant", content: "Kész", cards: [card] });
  });
});
