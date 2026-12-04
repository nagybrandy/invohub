import TestRenderer, { act } from "react-test-renderer";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});

const mockSend = jest.fn();
let mockState: { messages: any[]; sending: boolean; error: string | null } = { messages: [], sending: false, error: null };
jest.mock("@/hooks/useAssistant", () => ({
  useAssistant: () => ({ ...mockState, send: mockSend, reset: jest.fn() }),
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
});
