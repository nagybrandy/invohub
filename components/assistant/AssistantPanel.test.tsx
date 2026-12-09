import TestRenderer, { act } from "react-test-renderer";
import { ScrollView } from "react-native";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
for (const m of ["box", "hstack", "text", "pressable", "vstack", "button", "heading"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#1", muted: "#2", destructive: "#3", ok: "#4", warn: "#5" }),
}));
jest.mock("@/lib/ui/focus-element", () => ({ focusElement: jest.fn() }));
jest.mock("@/lib/assistant/secure-update", () => ({ submitSecureUpdate: jest.fn() }));
jest.mock("@/lib/assistant/open-look-preview", () => ({ openLookPreview: jest.fn() }));
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});

const send = jest.fn();
const retry = jest.fn();
const confirm = jest.fn();
const cancel = jest.fn();

function api(over: Record<string, unknown> = {}) {
  return {
    messages: [] as any[],
    sending: false,
    error: null as string | null,
    actions: {} as Record<string, unknown>,
    send,
    retry,
    confirm,
    cancel,
    ...over,
  } as any;
}

const mounted: TestRenderer.ReactTestRenderer[] = [];
function render(assistant = api(), props = {}) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantPanel assistant={assistant} {...props} />);
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
beforeEach(() => jest.clearAllMocks());

const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const json = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

describe("AssistantPanel", () => {
  describe("empty state (F7)", () => {
    it("shows the title, the read-only note and three 44 px suggestion rows", () => {
      const r = render();
      expect(json(r)).toContain("assistant.empty.title");
      expect(json(r)).toContain("assistant.readOnlyNote");
      const row = byId(r, "assistant-suggestion-unpaid")[0];
      expect(row.props.className).toContain("min-h-[44px]");
      act(() => row.props.onPress());
      expect(send).toHaveBeenCalledWith("assistant.suggestions.unpaid");
    });

    it("centres the welcome block in the dialog and shows the suggestions as pill chips", () => {
      const r = render();
      expect(byId(r, "assistant-panel-body")[0].props.className).toContain("items-center");
      expect(byId(r, "assistant-scroll")[0].props.contentContainerClassName).toContain("justify-center");
      expect(byId(r, "assistant-suggestion-unpaid")[0].props.className).toContain("rounded-full");
    });

    it("stops centring once the chat has messages", () => {
      const r = render(api({ messages: [{ role: "user", content: "q" }] }));
      expect(byId(r, "assistant-scroll")[0].props.contentContainerClassName).not.toContain("justify-center");
    });

    it("drops the read-only note once there are messages", () => {
      const r = render(api({ messages: [{ role: "user", content: "q" }] }));
      expect(json(r)).not.toContain("assistant.readOnlyNote");
    });
  });

  it("the transcript scrolls (F1) and follows new content", () => {
    const r = render(api({ messages: [{ role: "user", content: "q" }] }));
    const scroll = r.root.findByType(ScrollView);
    expect(typeof scroll.props.onContentSizeChange).toBe("function");
    expect(scroll.props.contentContainerClassName).toContain("gap-3");
  });

  describe("live regions only on assistant output (F4)", () => {
    it("user bubbles are not live; assistant bubbles and the trail are polite", () => {
      const r = render(
        api({
          messages: [
            { role: "user", content: "q" },
            { role: "assistant", content: "a", toolsUsed: ["list_invoices"] },
          ],
        }),
      );
      expect(byId(r, "assistant-message-user")[0].props.accessibilityLiveRegion).toBeUndefined();
      expect(byId(r, "assistant-message-assistant")[0].props.accessibilityLiveRegion).toBe("polite");
      expect(byId(r, "assistant-trail")[0].props.accessibilityLiveRegion).toBe("polite");
      expect(byId(r, "assistant-transcript")[0].props.accessibilityLiveRegion).toBeUndefined();
    });

    it("thinking row is polite", () => {
      const r = render(api({ sending: true }));
      expect(byId(r, "assistant-thinking")[0].props.accessibilityLiveRegion).toBe("polite");
      expect(json(r)).toContain("assistant.thinking");
    });
  });

  it("tool trail lists de-duplicated read/draft tools and leaves confirm tools to their card (F14)", () => {
    const r = render(
      api({
        messages: [{ role: "assistant", content: "a", toolsUsed: ["list_invoices", "list_invoices", "create_invoice_draft", "issue_invoice"] }],
      }),
    );
    expect(json(r)).toContain("assistant.trail.lead");
    expect(json(r)).toContain("assistant.trail.tools.list_invoices");
    expect(json(r)).toContain("assistant.trail.tools.create_invoice_draft");
    expect(json(r)).not.toContain("issue_invoice");
  });

  describe("errors (F6)", () => {
    it("generic: an alert box with a retry that re-sends the last message", () => {
      const r = render(api({ error: "generic", messages: [{ role: "user", content: "q" }] }));
      expect(byId(r, "assistant-error")[0].props.accessibilityRole).toBe("alert");
      expect(json(r)).toContain("assistant.errors.generic");
      act(() => byId(r, "assistant-retry")[0].props.onPress());
      expect(retry).toHaveBeenCalled();
    });

    it.each(["rate_limited", "token_budget", "assistant_unavailable"])("%s: no retry button", (code) => {
      const r = render(api({ error: code, messages: [{ role: "user", content: "q" }] }));
      expect(byId(r, "assistant-retry")).toHaveLength(0);
      expect(json(r)).toContain(`assistant.errors.${code}`);
    });

    it("the warn tone is used for rate limit and budget", () => {
      expect(json(render(api({ error: "rate_limited" })))).toContain("bg-warn-wash");
    });
  });

  it("opens a draft in the composer and closes the sheet", () => {
    const onNavigate = jest.fn();
    const r = render(
      api({
        messages: [
          { role: "assistant", content: "", cards: [{ type: "draft", id: "inv-1", documentType: "invoice", clientName: "X", currency: "HUF", gross: 1, dueDate: "2026-12-12", lineCount: 1 }] },
        ],
      }),
      { onNavigate },
    );
    act(() => byId(r, "assistant-draft-open")[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith("/invoices/inv-1/edit");
    expect(onNavigate).toHaveBeenCalled();
  });

  it("result cards: an invoice row opens the invoice (a draft in the editor), the footer opens the list", () => {
    const onNavigate = jest.fn();
    const rows = [
      { id: "i1", number: "2026-1", documentType: "invoice", clientName: "A", dueDate: "2026-12-12", gross: 1, currency: "HUF", status: "unpaid" },
      { id: "d1", number: null, documentType: "invoice", clientName: "B", dueDate: "2026-12-12", gross: 1, currency: "HUF", status: "draft" },
    ];
    const r = render(
      api({
        messages: [
          {
            role: "assistant",
            content: "Két számla:",
            cards: [
              { type: "invoiceList", total: 2, rows },
              { type: "unpaidSummary", outstanding: 2, overdue: 0, overdueCount: 0, oldestOverdueDays: 0, currency: "HUF" },
            ],
          },
        ],
      }),
      { onNavigate },
    );
    expect(byId(r, "assistant-unpaid-card").length).toBeGreaterThan(0);
    const press = (id: string, i: number) =>
      r.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === "function" && n.parent?.props.testID !== id)[i].props.onPress();
    act(() => press("assistant-invoice-row", 0));
    act(() => press("assistant-invoice-row", 1));
    act(() => press("assistant-invoice-list-all", 0));
    expect(mockPush.mock.calls.map((c) => c[0])).toEqual(["/invoices/i1", "/invoices/d1/edit", "/invoices"]);
    expect(onNavigate).toHaveBeenCalledTimes(3);
  });

  describe("choice cards (F8, F15)", () => {
    const options = [{ id: "n1", label: "Nagy A" }, { id: "n2", label: "Nagy B" }];
    const messages = [{ role: "assistant", content: "Melyik?", cards: [{ type: "choice", kind: "partner", options }] }];

    it("sends the id-bearing text but shows only the label, then marks the chosen row", () => {
      const r = render(api({ messages }));
      act(() => byId(r, "assistant-choice-n2")[0].props.onPress());
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toContain('"id":"n2"');
      expect(send.mock.calls[0][1]).toEqual({ display: 'assistant.choice.partnerChosen:{"name":"Nagy B"}' });
      expect(byId(r, "assistant-choice-n2")[0].props.accessibilityState).toMatchObject({ selected: true });
    });

    it("an older choice card is inert", () => {
      const r = render(api({ messages: [...messages, { role: "user", content: "x" }] }));
      act(() => byId(r, "assistant-choice-n1")[0].props.onPress?.());
      expect(send).not.toHaveBeenCalled();
    });
  });

  it("confirm card buttons go to the confirm endpoint, never to the model", () => {
    const r = render(
      api({
        messages: [
          {
            role: "assistant",
            content: "Kattints.",
            cards: [{ type: "confirm", pendingId: "p1", action: "issue", expiresAt: new Date(Date.now() + 600_000).toISOString(), summary: { clientName: "X", gross: 1, currency: "HUF", willSubmitToNav: false } }],
          },
        ],
      }),
    );
    act(() => byId(r, "assistant-confirm-primary")[0].props.onPress());
    expect(confirm).toHaveBeenCalledWith("p1");
    expect(send).not.toHaveBeenCalled();
    act(() => byId(r, "assistant-confirm-cancel")[0].props.onPress());
    expect(cancel).toHaveBeenCalledWith("p1");
  });

  it("assistant text is plain: no link or image role is ever produced from model output", () => {
    const r = render(api({ messages: [{ role: "assistant", content: "[x](https://evil.example) <img src=x onerror=1>" }] }));
    expect(r.root.findAll((n) => n.props?.accessibilityRole === "link" || n.props?.accessibilityRole === "image")).toHaveLength(0);
  });

  describe("FAQ answers and saved chats", () => {
    const source = { id: "faq-a", question: "Melyik árfolyam?", url: "https://digitalconto.hu/hu/gyik/#faq-a", sectionTitle: "S", fetchedAt: "2026-12-05T12:00:00Z" };

    it("renders the source card (with the disclaimer) under the cited answer", () => {
      const r = render(api({ messages: [{ role: "assistant", content: "MNB.", sources: [source], disclaimer: "tax" }] }));
      expect(byId(r, "faq-source-card").length).toBeGreaterThan(0);
      expect(json(r)).toContain("assistant.faq.disclaimer");
    });

    it("shows the fixed no-match notice instead of model text, with no source card", () => {
      const r = render(api({ messages: [{ role: "assistant", content: "", notice: "noMatch" }] }));
      expect(json(r)).toContain("assistant.faq.noMatch");
      expect(byId(r, "faq-source-card")).toHaveLength(0);
    });

    it("shows the unavailable notice", () => {
      expect(json(render(api({ messages: [{ role: "assistant", content: "", notice: "unavailable" }] })))).toContain("assistant.faq.unavailable");
    });

    it("says so when the chat was deleted elsewhere", () => {
      const r = render(api({ error: "conversation_gone" }));
      expect(json(r)).toContain("assistant.chats.deletedElsewhere");
    });
  });
});

describe("AssistantPanel: form cards", () => {
  const submitForm = jest.fn();
  const values: any = { partner: { mode: "saved", clientId: "c1", name: "Nagy" }, lineItems: [{ description: "x", quantity: 1, unit: "db", unitPrice: 1, vat: "27" }], issueDate: "2026-12-07", dueDate: "2026-12-15", paymentMethod: "transfer", currency: "HUF" };
  const form = (formId: string): any => ({ type: "form", kind: "invoiceDraft", formId, mode: "create", documentType: "invoice", values, missing: [], options: { vat: ["27"], currencies: ["HUF"], units: ["db"] }, dueDateSource: "account" });

  it("only the latest unanswered form is editable; older ones collapse", () => {
    const r = render(api({ submitForm, messages: [
      { role: "assistant", content: "", cards: [form("f1")] },
      { role: "user", content: "again" },
      { role: "assistant", content: "", cards: [form("f2")] },
    ] }));
    expect(byId(r, "assistant-form-superseded").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-form-submit").length).toBeGreaterThan(0);
  });

  it("submitting calls submitForm with the card and the values", () => {
    const r = render(api({ submitForm, messages: [{ role: "assistant", content: "", cards: [form("f1")] }] }));
    act(() => byId(r, "assistant-form-submit")[0].props.onPress());
    expect(submitForm).toHaveBeenCalledWith(expect.objectContaining({ formId: "f1" }), values);
  });

  it("an answered form shows the summary, the fixed user line and the fixed server line", () => {
    const r = render(api({ submitForm, messages: [
      { role: "assistant", content: "", cards: [form("f1")] },
      { role: "user", content: "", formSubmit: { formId: "f1", values } },
      { role: "assistant", content: "", notice: "formDraftCreated", cards: [{ type: "draft", id: "i1", documentType: "invoice", clientName: "Nagy", currency: "HUF", gross: 1, dueDate: "2026-12-15", lineCount: 1 }] },
    ] }));
    expect(byId(r, "assistant-form-summary").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-form-submit")).toHaveLength(0);
    expect(json(r)).toContain("assistant.form.submitted");
    expect(json(r)).toContain("assistant.form.draftCreated");
    expect(byId(r, "assistant-draft-card").length).toBeGreaterThan(0);
  });
});

describe("AssistantPanel: partner form", () => {
  const submitForm = jest.fn();
  const values: any = { clientType: "private", name: "Nagy Péter", zipCode: "1011", city: "Budapest", address: "Fő u. 1", country: "HU" };
  const form = (formId: string): any => ({ type: "form", kind: "partner", formId, values, missing: [] });

  it("renders the partner card (not the invoice card) and submits its values", () => {
    const r = render(api({ submitForm, messages: [{ role: "assistant", content: "", cards: [form("pf1")] }] }));
    expect(byId(r, "assistant-partner-form-card").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-form-card")).toHaveLength(0);
    act(() => byId(r, "assistant-partner-form-submit")[0].props.onPress());
    expect(submitForm).toHaveBeenCalledWith(expect.objectContaining({ formId: "pf1", kind: "partner" }), values);
  });

  it("an answered partner form shows its summary, the fixed lines and the confirm card", () => {
    const r = render(api({ submitForm, messages: [
      { role: "assistant", content: "", cards: [form("pf1")] },
      { role: "user", content: "", formSubmit: { formId: "pf1", values } },
      { role: "assistant", content: "", notice: "formPartnerReady", cards: [{ type: "confirm", pendingId: "p1", action: "partner", expiresAt: "2026-12-08T10:00:00.000Z", summary: { fields: [{ field: "name", value: "Nagy Péter" }] } }] },
    ] }));
    expect(byId(r, "assistant-partner-form-summary").length).toBeGreaterThan(0);
    expect(json(r)).toContain("assistant.form.submitted");
    expect(json(r)).toContain("assistant.form.partnerReady");
  });

  it("the exists notice names the stored partner", () => {
    const r = render(api({ submitForm, messages: [{ role: "assistant", content: "", notice: "formPartnerExists", noticeName: "Nagy Péter" }] }));
    expect(json(r)).toContain("assistant.form.partnerExists");
    expect(json(r)).toContain("Nagy Péter");
  });
});

describe("AssistantPanel: receipt form", () => {
  const submitForm = jest.fn();
  const values: any = { mode: "total", lineItems: [], totalAmount: 6350, paymentMethod: "cash", currency: "HUF" };
  const form = (formId: string): any => ({ type: "form", kind: "receipt", formId, values, missing: [], options: { currencies: ["HUF", "EUR"] } });

  it("renders the receipt card (not the invoice or partner card) and submits its values", () => {
    const r = render(api({ submitForm, messages: [{ role: "assistant", content: "", cards: [form("rf1")] }] }));
    expect(byId(r, "assistant-receipt-form-card").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-form-card")).toHaveLength(0);
    expect(byId(r, "assistant-partner-form-card")).toHaveLength(0);
    act(() => byId(r, "assistant-receipt-form-submit")[0].props.onPress());
    expect(submitForm).toHaveBeenCalledWith(expect.objectContaining({ formId: "rf1", kind: "receipt" }), values);
  });

  it("an answered receipt form shows its summary, the fixed lines and the confirm card", () => {
    const r = render(api({ submitForm, messages: [
      { role: "assistant", content: "", cards: [form("rf1")] },
      { role: "user", content: "", formSubmit: { formId: "rf1", values } },
      { role: "assistant", content: "", notice: "formReceiptReady", cards: [{ type: "confirm", pendingId: "p1", action: "receipt", expiresAt: "2026-12-08T10:00:00.000Z", summary: { gross: 6350, currency: "HUF", willSubmitToNav: false } }] },
    ] }));
    expect(byId(r, "assistant-receipt-form-summary").length).toBeGreaterThan(0);
    expect(json(r)).toContain("assistant.form.submitted");
    expect(json(r)).toContain("assistant.form.receiptReady");
  });

  it("an older unanswered receipt form is collapsed", () => {
    const r = render(api({ submitForm, messages: [{ role: "assistant", content: "", cards: [form("rf1")] }, { role: "assistant", content: "ok" }] }));
    expect(byId(r, "assistant-receipt-form-superseded").length).toBeGreaterThan(0);
  });
});

describe("AssistantPanel: scrolling around forms", () => {
  const values: any = { partner: { mode: "new", clientType: "private_person", name: "Kovács Anna" }, lineItems: [{ description: "x", quantity: 1, unit: "db", unitPrice: 1, vat: null }], issueDate: "2026-12-07", dueDate: "2026-12-15", paymentMethod: "transfer", currency: "HUF" };
  const form: any = { type: "form", kind: "invoiceDraft", formId: "f1", mode: "create", documentType: "invoice", values, missing: [], options: { vat: ["27"], currencies: ["HUF"], units: ["db"] }, dueDateSource: "fallback" };

  function scrollSpies(r: TestRenderer.ReactTestRenderer) {
    const inst = r.root.findByType(ScrollView).instance as any;
    inst.scrollToEnd = jest.fn();
    inst.scrollTo = jest.fn();
    return inst as { scrollToEnd: jest.Mock; scrollTo: jest.Mock };
  }
  const grow = (r: TestRenderer.ReactTestRenderer) =>
    act(() => r.root.findByType(ScrollView).props.onContentSizeChange(400, 900));
  const layout = (r: TestRenderer.ReactTestRenderer, id: string, y: number) =>
    act(() => byId(r, id)[0].props.onLayout({ nativeEvent: { layout: { x: 0, y, width: 300, height: 200 } } }));

  it("a new text message still follows the transcript to the end", () => {
    const r = render(api({ messages: [{ role: "user", content: "q" }] }));
    const s = scrollSpies(r);
    grow(r);
    expect(s.scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("content growing inside the same message (form errors) does not pull the view to the bottom", () => {
    const r = render(api({ messages: [{ role: "user", content: "q" }] }));
    const s = scrollSpies(r);
    grow(r);
    grow(r);
    expect(s.scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("a newly arrived form opens at its top, not at its buttons", () => {
    const r = render(api({ submitForm: jest.fn(), messages: [{ role: "user", content: "q" }, { role: "assistant", content: "Kérem a címet.", cards: [form] }] }));
    const s = scrollSpies(r);
    layout(r, "assistant-transcript", 16);
    layout(r, "assistant-message-1", 120);
    grow(r);
    expect(s.scrollToEnd).not.toHaveBeenCalled();
    expect(s.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 128 }));
  });

  it("a failed form submit with no text field to focus brings the form's top (the alert) into view", () => {
    const r = render(api({ submitForm: jest.fn(), messages: [{ role: "user", content: "q" }, { role: "assistant", content: "", cards: [{ ...form, values: { ...values, partner: { mode: "saved", clientId: "c1", name: "Nagy" } } }] }] }));
    const s = scrollSpies(r);
    layout(r, "assistant-transcript", 16);
    layout(r, "assistant-message-1", 120);
    act(() => byId(r, "assistant-form-submit")[0].props.onPress());
    expect(s.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 128 }));
  });
});
