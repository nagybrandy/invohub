// The Főoldal bar renders only when the host says the assistant is on for this user, and is
// an entry point only: it asks the host to open the (shared) dialog.
import TestRenderer, { act } from "react-test-renderer";
import { ScrollView } from "react-native";
import { AssistantBar } from "@/components/assistant/AssistantBar";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
for (const m of ["box", "text", "pressable", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#4f46e5", muted: "#666" }) }));

let mockHost: Record<string, unknown> | null = null;
jest.mock("@/components/assistant/AssistantHost", () => ({ useAssistantHost: () => mockHost }));
jest.mock("@/components/assistant/AssistantPanel", () => ({ ASSISTANT_SUGGESTION_KEYS: ["unpaid", "overdue", "latest"] }));

const ask = jest.fn();
const newChat = jest.fn();
const resume = jest.fn();

function render() {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantBar />);
  });
  return r;
}
beforeEach(() => {
  jest.clearAllMocks();
  mockHost = { available: true, ask, newChat, resume };
});

const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });

describe("AssistantBar", () => {
  it("renders nothing when the assistant is off for this user, or outside the host", () => {
    mockHost = { available: false, ask, newChat };
    expect(render().toJSON()).toBeNull();
    mockHost = null;
    expect(render().toJSON()).toBeNull();
  });

  it("renders a 52 px bar with a decorative send box, and opens the assistant by the resume rule on press", () => {
    const r = render();
    const bar = byId(r, "assistant-bar")[0];
    expect(bar.props.className).toContain("h-[52px]");
    expect(bar.props.accessibilityRole).toBe("button");
    expect(bar.props.accessibilityLabel).toBe("assistant.barLabel");
    act(() => bar.props.onPress());
    expect(resume).toHaveBeenCalled();
    expect(newChat).not.toHaveBeenCalled();
  });

  it("chips are one horizontal scroller on phones with 44 px targets (F2, F11)", () => {
    const r = render();
    const scroller = r.root.findAllByType(ScrollView).find((s) => s.props.testID === "assistant-chips")!;
    expect(scroller.props.horizontal).toBe(true);
    expect(scroller.props.showsHorizontalScrollIndicator).toBe(false);
    const chip = byId(r, "assistant-bar-chip-unpaid")[0];
    expect(chip.props.className).toContain("phone:h-11");
    expect(chip.props.className).toContain("h-9");
  });

  it("a chip asks the host to start a new chat with that question", () => {
    const r = render();
    act(() => byId(r, "assistant-bar-chip-unpaid")[0].props.onPress());
    expect(ask).toHaveBeenCalledWith("assistant.suggestions.unpaid");
  });
});
