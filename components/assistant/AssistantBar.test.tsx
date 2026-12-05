// The Főoldal bar renders only when the server says the assistant is on for this
// user, and opens the chat dialog (own header, scrolling transcript, pinned composer).
import TestRenderer, { act } from "react-test-renderer";
import { ScrollView } from "react-native";
import { AssistantBar } from "@/components/assistant/AssistantBar";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
for (const m of ["box", "hstack", "text", "pressable", "vstack", "heading", "button"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});
jest.mock("@/lib/assistant/secure-update", () => ({ submitSecureUpdate: jest.fn() }));
jest.mock("@/lib/assistant/open-look-preview", () => ({ openLookPreview: jest.fn() }));
jest.mock("@/lib/companies/pick-logo", () => ({ logoPickerSupported: true, pickLogoFile: jest.fn() }));
jest.mock("@/lib/ui/focus-element", () => ({ focusElement: jest.fn() }));

let sheetProps: Record<string, any> = {};
jest.mock("@/components/ui/sheet", () => {
  const { View } = require("react-native");
  return {
    Sheet: (props: { open: boolean; children?: React.ReactNode; footer?: React.ReactNode; testID?: string }) => {
      sheetProps = props;
      return props.open ? (
        <View testID={props.testID}>
          {props.children}
          {props.footer}
        </View>
      ) : null;
    },
  };
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#4f46e5", muted: "#666", destructive: "#f00", ok: "#0a0", warn: "#a60" }),
}));

let mockAvailable = false;
const mockReset = jest.fn();
const mockSend = jest.fn();
let mockError: string | null = null;
jest.mock("@/hooks/useAssistant", () => ({
  useAssistantAvailable: () => mockAvailable,
  useAssistant: () => ({
    messages: [],
    sending: false,
    error: mockError,
    send: mockSend,
    retry: jest.fn(),
    reset: mockReset,
    actions: {},
    confirm: jest.fn(),
    cancel: jest.fn(),
    uploadAttachment: jest.fn(),
    showSecureForm: jest.fn(),
  }),
}));

const mounted: TestRenderer.ReactTestRenderer[] = [];
function render() {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantBar />);
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
beforeEach(() => {
  jest.clearAllMocks();
  mockError = null;
  sheetProps = {};
});

const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const panels = (r: TestRenderer.ReactTestRenderer) =>
  r.root.findAll((n) => typeof n.type === "string" && n.props.testID === "assistant-panel");

describe("AssistantBar", () => {
  it("renders nothing when the assistant is off for this user", () => {
    mockAvailable = false;
    expect(render().toJSON()).toBeNull();
  });

  describe("when on", () => {
    beforeEach(() => {
      mockAvailable = true;
    });

    it("renders a 52 px bar with a decorative send box, and opens the dialog on press", () => {
      const r = render();
      const bar = byId(r, "assistant-bar")[0];
      expect(bar.props.className).toContain("h-[52px]");
      expect(bar.props.accessibilityRole).toBe("button");
      expect(bar.props.accessibilityLabel).toBe("assistant.barLabel");
      expect(panels(r)).toHaveLength(0);
      act(() => bar.props.onPress());
      expect(panels(r).length).toBeGreaterThan(0);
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

    it("a chip opens the dialog and sends that question", () => {
      const r = render();
      act(() => byId(r, "assistant-bar-chip-unpaid")[0].props.onPress());
      expect(mockReset).toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledWith("assistant.suggestions.unpaid");
    });

    it("dialog: 560 wide, own header, composer pinned in the footer (F1, F12)", () => {
      const r = render();
      act(() => byId(r, "assistant-bar")[0].props.onPress());
      expect(sheetProps.maxWidth).toBe(560);
      expect(sheetProps.hideHeader).toBe(true);
      expect(sheetProps.bare).toBe(true);
      expect(sheetProps.footer).toBeTruthy();
      expect(byId(r, "assistant-input").length).toBeGreaterThan(0);
      expect(byId(r, "assistant-scroll").length).toBeGreaterThan(0);
    });

    it("header has a new-chat button (resets) and a close button, each 44 px on phones", () => {
      const r = render();
      act(() => byId(r, "assistant-bar")[0].props.onPress());
      mockReset.mockClear();
      const fresh = byId(r, "assistant-new-chat")[0];
      expect(fresh.props.accessibilityLabel).toBe("assistant.newChat");
      expect(fresh.props.className).toContain("phone:h-11");
      act(() => fresh.props.onPress());
      expect(mockReset).toHaveBeenCalled();
      act(() => byId(r, "assistant-close")[0].props.onPress());
      expect(panels(r)).toHaveLength(0);
    });

    it("budget exhausted disables the composer input", () => {
      mockError = "token_budget";
      const r = render();
      act(() => byId(r, "assistant-bar")[0].props.onPress());
      expect(byId(r, "assistant-input")[0].props.editable).toBe(false);
    });
  });
});
