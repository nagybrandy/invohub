// The Főoldal bar renders only when the server says the assistant is on for this
// user, and opens the chat panel on press.
import TestRenderer, { act } from "react-test-renderer";
import { AssistantBar } from "@/components/assistant/AssistantBar";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});

jest.mock("@/components/ui/sheet", () => {
  const { View } = require("react-native");
  return {
    Sheet: ({ open, children, testID }: { open: boolean; children?: React.ReactNode; testID?: string }) =>
      open ? <View testID={testID}>{children}</View> : null,
  };
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#4f46e5", muted: "#666" }) }));

let mockAvailable = false;
jest.mock("@/hooks/useAssistant", () => ({
  useAssistantAvailable: () => mockAvailable,
  useAssistant: () => ({ messages: [], sending: false, error: null, send: jest.fn(), reset: jest.fn() }),
}));

function render() {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantBar />);
  });
  return r;
}

// Host nodes only: the mocked Sheet element itself carries the testID even while closed.
const panels = (r: TestRenderer.ReactTestRenderer) =>
  r.root.findAll((n) => typeof n.type === "string" && n.props.testID === "assistant-panel");

describe("AssistantBar", () => {
  it("renders nothing when the assistant is off for this user", () => {
    mockAvailable = false;
    const r = render();
    expect(r.toJSON()).toBeNull();
  });

  it("renders the prompt bar when on, and opens the panel on press", () => {
    mockAvailable = true;
    const r = render();
    expect(r.root.findAllByProps({ testID: "assistant-bar" }).length).toBeGreaterThan(0);
    expect(panels(r)).toHaveLength(0);
    act(() => {
      r.root.findAllByProps({ testID: "assistant-bar" })[0].props.onPress();
    });
    expect(panels(r).length).toBeGreaterThan(0);
  });
});
