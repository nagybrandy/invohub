import TestRenderer, { act } from "react-test-renderer";
import { useAssistant, useAssistantAccess, useAssistantAvailable } from "@/hooks/useAssistant";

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

describe("useAssistantAccess", () => {
  it("reports availability and consent from the server; agree() records consent", async () => {
    mockApiFetch.mockResolvedValueOnce({ enabled: true, consented: false });
    const h = render(() => useAssistantAccess());
    await act(async () => {});
    expect(h.current).toMatchObject({ available: true, consented: false });

    mockApiFetch.mockResolvedValueOnce({ consented: true });
    await act(async () => {
      await h.current.agree();
    });
    expect(mockApiFetch).toHaveBeenLastCalledWith("/api/assistant/consent", { method: "POST", body: JSON.stringify({ agree: true }) });
    expect(h.current.consented).toBe(true);
  });

  it("treats a missing consented field as not agreed", async () => {
    mockApiFetch.mockResolvedValueOnce({ enabled: true });
    const h = render(() => useAssistantAccess());
    await act(async () => {});
    expect(h.current.consented).toBe(false);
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

describe("useAssistant display text, tool trail and retry", () => {
  it("shows the display text in the bubble but sends the id-bearing text to the API (F8)", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "ok" });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("I choose the partner X (id: n2).", { display: "X" });
    });
    expect(h.current.messages[0]).toEqual({ role: "user", content: "X" });
    expect(JSON.parse(mockApiFetch.mock.calls[0][1].body).message).toBe("I choose the partner X (id: n2).");
  });

  it("keeps toolsUsed on the assistant message (F14)", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "k", toolsUsed: ["list_invoices"] });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("q");
    });
    expect(h.current.messages[1]).toEqual({ role: "assistant", content: "k", toolsUsed: ["list_invoices"] });
  });

  it("retry re-sends the last user text without adding a second bubble (F6)", async () => {
    mockApiFetch.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 500, code: "generic" }));
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("hello");
    });
    expect(h.current.error).toBe("generic");
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "back" });
    await act(async () => {
      await h.current.retry();
    });
    expect(h.current.error).toBeNull();
    expect(h.current.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(JSON.parse(mockApiFetch.mock.calls[1][1].body).message).toBe("hello");
  });
});

describe("useAssistant attachments and secure forms", () => {
  it("uploadAttachment posts base64 to the staging route and returns id/mime/size", async () => {
    mockApiFetch.mockResolvedValueOnce({ attachment: { id: "a1", mime: "image/png", size: 10 } });
    const h = render(() => useAssistant());
    let info: unknown;
    await act(async () => {
      info = await h.current.uploadAttachment("QUJD");
    });
    expect(mockApiFetch.mock.calls[0][0]).toBe("/api/assistant/attachment");
    expect(JSON.parse(mockApiFetch.mock.calls[0][1].body)).toEqual({ base64: "QUJD" });
    expect(info).toEqual({ id: "a1", mime: "image/png", size: 10 });
  });

  it("send with an attachment passes only its id to the chat route", async () => {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "ok" });
    const h = render(() => useAssistant());
    const attachment = { id: "a1", mime: "image/png", size: 10 };
    await act(async () => {
      await h.current.send("ez a logóm", { attachment });
    });
    expect(JSON.parse(mockApiFetch.mock.calls[0][1].body)).toEqual({ message: "ez a logóm", attachmentIds: ["a1"] });
    expect(h.current.messages[0]).toEqual({ role: "user", content: "ez a logóm", attachment });
  });

  it("showSecureForm adds a local card and makes no request", () => {
    const h = render(() => useAssistant());
    act(() => h.current.showSecureForm("nav_credentials"));
    expect(h.current.messages[0].cards).toEqual([{ type: "secureForm", kind: "nav_credentials" }]);
    expect(mockApiFetch).not.toHaveBeenCalled();
  });
});

describe("useAssistant confirm / cancel", () => {
  it("confirm posts the pending id (no model involved) and records the result", async () => {
    mockApiFetch.mockResolvedValueOnce({ ok: true, tool: "issue_invoice", result: { invoiceNumber: "2026-7" } });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.confirm("p1");
    });
    expect(mockApiFetch.mock.calls[0][0]).toBe("/api/assistant/confirm");
    expect(JSON.parse(mockApiFetch.mock.calls[0][1].body)).toEqual({ pendingId: "p1" });
    expect(h.current.actions.p1).toMatchObject({ status: "done", result: { invoiceNumber: "2026-7" } });
  });

  it("confirm surfaces the server's error code", async () => {
    mockApiFetch.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 409, code: "changed_since" }));
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.confirm("p1");
    });
    expect(h.current.actions.p1).toMatchObject({ status: "error", code: "changed_since" });
  });

  it("cancel posts decision:cancel and marks the card cancelled", async () => {
    mockApiFetch.mockResolvedValueOnce({ ok: true });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.cancel("p1");
    });
    expect(JSON.parse(mockApiFetch.mock.calls[0][1].body)).toEqual({ pendingId: "p1", decision: "cancel" });
    expect(h.current.actions.p1.status).toBe("cancelled");
  });
});

describe("useAssistant form cards", () => {
  const values: any = { partner: { mode: "saved", clientId: "c1", name: "N" }, lineItems: [], issueDate: "2026-12-07", dueDate: "2026-12-15", paymentMethod: "transfer", currency: "HUF" };
  const form: any = { type: "form", kind: "invoiceDraft", formId: "f1", values };

  async function withForm() {
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", reply: "Töltsd ki.", cards: [form] });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.send("csinálj számlát");
    });
    return h;
  }

  it("submitForm posts conversationId, formId and values to the form route (no chat call)", async () => {
    const h = await withForm();
    mockApiFetch.mockResolvedValueOnce({ conversationId: "c1", notice: "formDraftCreated", cards: [{ type: "draft", id: "i1" }], duplicate: false });
    await act(async () => {
      await h.current.submitForm(form, values);
    });
    expect(mockApiFetch.mock.calls[1][0]).toBe("/api/assistant/form");
    expect(JSON.parse(mockApiFetch.mock.calls[1][1].body)).toEqual({ conversationId: "c1", formId: "f1", values });
    const last = h.current.messages.slice(-2);
    expect(last[0]).toMatchObject({ role: "user", formSubmit: { formId: "f1", values } });
    expect(last[1]).toMatchObject({ role: "assistant", notice: "formDraftCreated", cards: [{ type: "draft", id: "i1" }] });
    expect(h.current.forms.f1).toMatchObject({ status: "done" });
  });

  it("is busy while the request runs and ignores a second press", async () => {
    const h = await withForm();
    let release!: (v: unknown) => void;
    mockApiFetch.mockReturnValueOnce(new Promise((r) => (release = r)));
    act(() => void h.current.submitForm(form, values));
    expect(h.current.forms.f1.status).toBe("busy");
    await act(async () => {
      await h.current.submitForm(form, values);
    });
    expect(mockApiFetch).toHaveBeenCalledTimes(2);
    await act(async () => release({ conversationId: "c1", notice: "formDraftCreated", cards: [] }));
  });

  it("keeps the form editable and keeps the server's {path, code} errors on a 422", async () => {
    const h = await withForm();
    const errors = [{ path: "dueDate", code: "beforeIssue" }];
    mockApiFetch.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 422, code: "invalid", body: { errors } }));
    await act(async () => {
      await h.current.submitForm(form, values);
    });
    expect(h.current.forms.f1).toMatchObject({ status: "error", errors });
    expect(h.current.messages).toHaveLength(2);
  });

  it("maps other failures to a code and allows a retry", async () => {
    const h = await withForm();
    mockApiFetch.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 500, code: "internal" }));
    await act(async () => {
      await h.current.submitForm(form, values);
    });
    expect(h.current.forms.f1).toMatchObject({ status: "error", code: "internal" });
  });

  it("restores a submission from a saved chat (user bubble marker + draft notice)", async () => {
    mockApiFetch.mockResolvedValueOnce({
      conversation: {
        id: "c9", title: null, pending: {},
        messages: [
          { role: "assistant", content: "", ui: { cards: [form] } },
          { role: "user", content: "[form invoiceDraft submitted] {}", ui: { formSubmit: { formId: "f1", values } } },
          { role: "assistant", content: "Draft saved", ui: { formId: "f1", notice: "formDraftCreated", cards: [{ type: "draft", id: "i1" }] } },
        ],
      },
    });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.open("c9");
    });
    expect(h.current.messages[1]).toMatchObject({ role: "user", formSubmit: { formId: "f1" } });
    expect(h.current.messages[2]).toMatchObject({ notice: "formDraftCreated" });
  });

  it("a saved chat with an unfinished submission drops the claim bubble, so the form can be submitted again", async () => {
    mockApiFetch.mockResolvedValueOnce({
      conversation: {
        id: "c9", title: null, pending: {},
        messages: [
          { role: "assistant", content: "", ui: { cards: [form] } },
          { role: "user", content: "[form invoiceDraft submitted] {}", ui: { formSubmit: { formId: "f1", values } } },
        ],
      },
    });
    const h = render(() => useAssistant());
    await act(async () => {
      await h.current.open("c9");
    });
    expect(h.current.messages).toHaveLength(1);
    expect(h.current.messages[0].cards?.[0]).toMatchObject({ type: "form" });
  });
});
