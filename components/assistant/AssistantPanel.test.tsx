import TestRenderer, { act } from "react-test-renderer";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#000", muted: "#666" }) }));
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});

const mockSend = jest.fn();
const mockConfirm = jest.fn();
const mockCancel = jest.fn();
let mockActions: Record<string, unknown> = {};
let mockState: { messages: any[]; sending: boolean; error: string | null } = { messages: [], sending: false, error: null };
jest.mock("@/hooks/useAssistant", () => ({
  useAssistant: () => ({ ...mockState, actions: mockActions, confirm: mockConfirm, cancel: mockCancel, send: mockSend, reset: jest.fn() }),
}));

function render(props = {}) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantPanel {...props} />);
  });
  return r;
}
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });

beforeEach(() => {
  jest.clearAllMocks();
  mockState = { messages: [], sending: false, error: null };
});

describe("AssistantPanel", () => {
  it("shows the read-only note and suggestion chips on an empty conversation", () => {
    const r = render();
    expect(byId(r, "assistant-suggestion-unpaid").length).toBeGreaterThan(0);
    expect(JSON.stringify(r.toJSON())).toContain("assistant.readOnlyNote");
  });

  it("sends the typed message on submit and ignores blank input", () => {
    const r = render();
    const input = byId(r, "assistant-input")[0];
    act(() => input.props.onChangeText("  szia  "));
    act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
    expect(mockSend).toHaveBeenCalledWith("szia");
    act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("sends a seed question once on mount", () => {
    render({ seed: "assistant.suggestions.unpaid" });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith("assistant.suggestions.unpaid");
  });

  it("renders bubbles and a translated error", () => {
    mockState = { messages: [{ role: "user", content: "q" }, { role: "assistant", content: "a" }], sending: false, error: "token_budget" };
    const r = render();
    expect(byId(r, "assistant-message-user").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-message-assistant").length).toBeGreaterThan(0);
    expect(JSON.stringify(r.toJSON())).toContain("assistant.errors.token_budget");
  });

  it("renders a draft card whose button opens the draft in the composer and closes the sheet", () => {
    const onNavigate = jest.fn();
    mockState = {
      messages: [
        { role: "assistant", content: "", cards: [{ type: "draft", id: "inv-1", documentType: "invoice", clientName: "DigitalConto Kft.", currency: "HUF", gross: 63500, dueDate: "2026-12-12", lineCount: 1 }] },
      ],
      sending: false,
      error: null,
    };
    const r = render({ onNavigate });
    act(() => byId(r, "assistant-draft-open")[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith("/invoices/inv-1/edit");
    expect(onNavigate).toHaveBeenCalled();
  });

  it("sends the server-resolved id when a choice is pressed, only on the latest card", () => {
    const options = [{ id: "n1", label: "Nagy A" }, { id: "n2", label: "Nagy B" }];
    mockState = {
      messages: [{ role: "assistant", content: "Melyik?", cards: [{ type: "choice", kind: "partner", options }] }],
      sending: false,
      error: null,
    };
    const r = render();
    act(() => byId(r, "assistant-choice-n2")[0].props.onPress());
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0]).toContain('"id":"n2"');

    // Once the conversation has moved on, an old choice card is inert.
    mockSend.mockClear();
    mockState = { ...mockState, messages: [...mockState.messages, { role: "user", content: "x" }] };
    const r2 = render();
    act(() => byId(r2, "assistant-choice-n1")[0].props.onPress?.());
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("renders a confirm card and wires its buttons to the confirm endpoint, not to the model", () => {
    mockActions = {};
    mockState = {
      messages: [
        {
          role: "assistant",
          content: "Kattints.",
          cards: [{ type: "confirm", pendingId: "p1", action: "issue", expiresAt: "2026-12-04T10:10:00.000Z", summary: { clientName: "X", gross: 1, currency: "HUF", willSubmitToNav: false } }],
        },
      ],
      sending: false,
      error: null,
    };
    const r = render();
    act(() => byId(r, "assistant-confirm-primary")[0].props.onPress());
    expect(mockConfirm).toHaveBeenCalledWith("p1");
    expect(mockSend).not.toHaveBeenCalled();
    act(() => byId(r, "assistant-confirm-cancel")[0].props.onPress());
    expect(mockCancel).toHaveBeenCalledWith("p1");
  });
});
