// AssistantDialog (slice 4): the centred dialog vs the docked side panel, the dock button and
// the composer remount that lets a repeated prefill land.
import TestRenderer, { act } from "react-test-renderer";
import * as React from "react";
import { AssistantDialog, type AssistantDialogProps } from "@/components/assistant/AssistantDialog";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }) }));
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
jest.mock("@/components/ui/confirm-dialog", () => ({ ConfirmDialog: () => null }));
jest.mock("@/components/layout/OverflowMenu", () => ({ OverflowMenu: () => null }));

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


const assistant = {
  messages: [],
  sending: false,
  error: null,
  send: jest.fn(),
  retry: jest.fn(),
  reset: jest.fn(),
  open: jest.fn(),
  conversationId: undefined,
  title: undefined,
  actions: {},
  confirm: jest.fn(),
  cancel: jest.fn(),
  uploadAttachment: jest.fn(),
  showSecureForm: jest.fn(),
  forms: {},
  submitForm: jest.fn(),
} as unknown as AssistantDialogProps["assistant"];

function props(over: Partial<AssistantDialogProps> = {}): AssistantDialogProps {
  return {
    open: true,
    onClose: jest.fn(),
    assistant,
    conversations: [{ id: "c1", title: "Egy", updatedAt: new Date() }],
    railOpen: false,
    onToggleRail: jest.fn(),
    onNewChat: jest.fn(),
    onOpenChat: jest.fn(),
    onRename: jest.fn(),
    onDelete: jest.fn(),
    logoUris: {},
    onLogoUri: jest.fn(),
    ...over,
  };
}
const mounted: TestRenderer.ReactTestRenderer[] = [];
function render(p: AssistantDialogProps) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantDialog {...p} />);
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
beforeEach(() => {
  sheetProps = {};
});
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => typeof n.type === "string" && n.props.testID === id);

describe("AssistantDialog", () => {
  it("has no dock button where docking is not possible", () => {
    const r = render(props());
    expect(byId(r, "assistant-dock-toggle")).toHaveLength(0);
  });

  it("the dock button says what it does and calls back", () => {
    const onToggleDock = jest.fn();
    const r = render(props({ onToggleDock }));
    const btn = r.root.findAllByProps({ testID: "assistant-dock-toggle" })[0];
    expect(btn.props.accessibilityLabel).toBe("assistant.launcher.dock");
    act(() => btn.props.onPress());
    expect(onToggleDock).toHaveBeenCalled();
  });

  it("docked: a 440 px complementary panel with header, transcript and composer, no Sheet", () => {
    const r = render(props({ docked: true, onToggleDock: jest.fn() }));
    expect(sheetProps.open).toBeUndefined();
    const dock = byId(r, "assistant-dock")[0];
    expect(dock.props.role).toBe("complementary");
    expect(dock.props.className).toContain("w-[440px]");
    expect(byId(r, "assistant-scroll").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-input").length).toBeGreaterThan(0);
    expect(r.root.findAllByProps({ testID: "assistant-dock-toggle" })[0].props.accessibilityLabel).toBe("assistant.launcher.undock");
  });

  it("docked and closed renders nothing", () => {
    const r = render(props({ docked: true, open: false }));
    expect(r.toJSON()).toBeNull();
  });

  it("docked: the chat list is a drawer over the panel, not a 300 px column", () => {
    const r = render(props({ docked: true, railOpen: true }));
    const rail = byId(r, "assistant-chat-rail")[0];
    expect(rail.props.className).toContain("absolute");
    expect(rail.props.className).not.toContain("w-[300px]");
  });

  it("centred: the dialog keeps its 560 / 880 widths", () => {
    render(props());
    expect(sheetProps.maxWidth).toBe(560);
    render(props({ railOpen: true }));
    expect(sheetProps.maxWidth).toBe(880);
  });

  it("a new composerKey remounts the composer so the same prefill lands again", () => {
    const r = render(props({ seedText: "Kérdés", composerKey: 1 }));
    act(() => byId(r, "assistant-input")[0].props.onChangeText(""));
    expect(byId(r, "assistant-input")[0].props.value).toBe("");
    act(() => r.update(<AssistantDialog {...props({ seedText: "Kérdés", composerKey: 2 })} />));
    expect(byId(r, "assistant-input")[0].props.value).toBe("Kérdés");
  });
});
