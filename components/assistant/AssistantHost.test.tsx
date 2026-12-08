// The shared assistant: entry points call into the host; the dialog it renders keeps the old
// structure (560 wide, own header, pinned composer), a chat list rail, and deletes are real.
import TestRenderer, { act } from "react-test-renderer";
import * as React from "react";
import { AssistantHostProvider, useAssistantHost, type AssistantHostApi } from "@/components/assistant/AssistantHost";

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

let mockAvailable = true;
let mockConsented = true;
const mockAgree = jest.fn().mockResolvedValue(undefined);
const mockReset = jest.fn();
const mockSend = jest.fn();
const mockOpen = jest.fn();
let mockError: string | null = null;
let mockConversationId: string | undefined;
let mockOnSaved: ((i: { conversationId: string }) => void) | undefined;
jest.mock("@/hooks/useAssistant", () => ({
  useAssistantAvailable: () => mockAvailable,
  useAssistantAccess: () => ({ available: mockAvailable, consented: mockConsented, agree: mockAgree }),
  useAssistant: (opts?: { onSaved?: (i: { conversationId: string }) => void }) => {
    mockOnSaved = opts?.onSaved;
    return {
      messages: [],
      sending: false,
      error: mockError,
      send: mockSend,
      retry: jest.fn(),
      reset: mockReset,
      open: mockOpen,
      conversationId: mockConversationId,
      title: undefined,
      actions: {},
      confirm: jest.fn(),
      cancel: jest.fn(),
      uploadAttachment: jest.fn(),
      showSecureForm: jest.fn(),
    };
  },
}));

const mockRefresh = jest.fn();
const mockRename = jest.fn().mockResolvedValue(undefined);
const mockRemove = jest.fn().mockResolvedValue(undefined);
let mockList = [
  { id: "c1", title: "Egy", updatedAt: new Date() },
  { id: "c2", title: "Kettő", updatedAt: new Date() },
];
jest.mock("@/hooks/useAssistantConversations", () => ({
  useAssistantConversations: () => ({ conversations: mockList, loading: false, refresh: mockRefresh, rename: mockRename, remove: mockRemove }),
}));

let host: AssistantHostApi | null = null;
function Probe() {
  host = useAssistantHost();
  return null;
}
const mounted: TestRenderer.ReactTestRenderer[] = [];
function render() {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(
      <AssistantHostProvider>
        <Probe />
      </AssistantHostProvider>,
    );
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
beforeEach(() => {
  jest.clearAllMocks();
  mockAvailable = true;
  mockConsented = true;
  mockError = null;
  mockConversationId = undefined;
  sheetProps = {};
  mockList = [
    { id: "c1", title: "Egy", updatedAt: new Date() },
    { id: "c2", title: "Kettő", updatedAt: new Date() },
  ];
});

const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const panels = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((n) => typeof n.type === "string" && n.props.testID === "assistant-panel");

describe("AssistantHostProvider", () => {
  it("is unavailable (and renders no dialog) when the assistant is off", () => {
    mockAvailable = false;
    const r = render();
    expect(host!.available).toBe(false);
    act(() => host!.newChat());
    expect(panels(r)).toHaveLength(0);
  });

  it("outside the provider the hook is null, so entry points render nothing", () => {
    let seen: unknown = "unset";
    function Lone() {
      seen = useAssistantHost();
      return null;
    }
    act(() => void TestRenderer.create(<Lone />));
    expect(seen).toBeNull();
  });

  it("exposes the saved chats newest first for the top-bar dropdown", () => {
    render();
    expect(host!.recent.map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("ask(text) opens the dialog on a NEW conversation with the text as the first message", () => {
    const r = render();
    act(() => host!.ask("mennyi az árfolyam?"));
    expect(mockReset).toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledWith("mennyi az árfolyam?");
    expect(panels(r).length).toBeGreaterThan(0);
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("without AI consent, ask(text) opens the consent card instead of sending (App Store 5.1.2(i))", async () => {
    mockConsented = false;
    const r = render();
    act(() => host!.ask("mennyi az árfolyam?"));
    expect(mockSend).not.toHaveBeenCalled();
    expect(byId(r, "assistant-consent").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-input")).toHaveLength(0);
    await act(async () => {
      byId(r, "assistant-consent-agree")[0].props.onPress();
    });
    expect(mockAgree).toHaveBeenCalled();
  });

  it("with AI consent, no consent card is shown", () => {
    const r = render();
    act(() => host!.newChat());
    expect(byId(r, "assistant-consent")).toHaveLength(0);
  });

  it("askSecret(text) opens the dialog with the text in the composer and sends nothing", () => {
    const r = render();
    act(() => host!.askSecret("jelszavam: hunter2hunter2"));
    expect(mockSend).not.toHaveBeenCalled();
    expect(byId(r, "assistant-secret-blocked").length).toBeGreaterThan(0);
  });

  it("openChat(id) opens that saved chat", () => {
    const r = render();
    act(() => host!.openChat("c2"));
    expect(mockOpen).toHaveBeenCalledWith("c2");
    expect(mockSend).not.toHaveBeenCalled();
    expect(panels(r).length).toBeGreaterThan(0);
  });

  it("openList() opens the most recent chat with the list rail open and the dialog widened", () => {
    const r = render();
    act(() => host!.openList());
    expect(mockOpen).toHaveBeenCalledWith("c1");
    expect(sheetProps.maxWidth).toBe(880);
    expect(byId(r, "assistant-chat-rail").length).toBeGreaterThan(0);
  });

  it("showAllChats() opens the list without changing the current chat", () => {
    render();
    act(() => host!.showAllChats());
    expect(mockOpen).not.toHaveBeenCalled();
    expect(sheetProps.maxWidth).toBe(880);
  });

  it("refreshes the saved-chat list after each saved answer", () => {
    render();
    act(() => mockOnSaved?.({ conversationId: "c3" }));
    expect(mockRefresh).toHaveBeenCalled();
  });

  describe("dialog", () => {
    it("is 560 wide, has its own header and the composer pinned in the footer (F1, F12)", () => {
      const r = render();
      act(() => host!.newChat());
      expect(sheetProps.maxWidth).toBe(560);
      expect(sheetProps.hideHeader).toBe(true);
      expect(sheetProps.bare).toBe(true);
      expect(sheetProps.footer).toBeTruthy();
      expect(byId(r, "assistant-input").length).toBeGreaterThan(0);
      expect(byId(r, "assistant-scroll").length).toBeGreaterThan(0);
    });

    it("header has a new-chat button (starts a fresh chat) and a close button, each 44 px on phones", () => {
      const r = render();
      act(() => host!.newChat());
      mockReset.mockClear();
      const fresh = byId(r, "assistant-new-chat")[0];
      expect(fresh.props.accessibilityLabel).toBe("assistant.newChat");
      expect(fresh.props.className).toContain("phone:h-11");
      act(() => fresh.props.onPress());
      expect(mockReset).toHaveBeenCalled();
      act(() => byId(r, "assistant-close")[0].props.onPress());
      expect(panels(r)).toHaveLength(0);
    });

    it("the list toggle widens and narrows the dialog", () => {
      const r = render();
      act(() => host!.newChat());
      expect(sheetProps.maxWidth).toBe(560);
      act(() => byId(r, "assistant-chats-toggle")[0].props.onPress());
      expect(sheetProps.maxWidth).toBe(880);
      act(() => byId(r, "assistant-chats-toggle")[0].props.onPress());
      expect(sheetProps.maxWidth).toBe(560);
    });

    it("budget exhausted disables the composer input", () => {
      mockError = "token_budget";
      const r = render();
      act(() => host!.newChat());
      expect(byId(r, "assistant-input")[0].props.editable).toBe(false);
    });
  });
});
