/** @jest-environment jsdom */
// The shared assistant: entry points call into the host; the dialog it renders keeps the old
// structure (560 wide, own header, pinned composer), a chat list rail, and deletes are real.
// Slice 4: the resume rule, openWith prefill, Cmd/Ctrl+K and the docked side panel.
import TestRenderer, { act } from "react-test-renderer";
import * as React from "react";
import { AssistantDialog } from "@/components/assistant/AssistantDialog";
import { invoiceFormContext } from "@/lib/assistant/forms/invoice-form";
import {
  AssistantDockSlot,
  AssistantHostProvider,
  AssistantPageSlot,
  useAssistantHost,
  type AssistantHostApi,
} from "@/components/assistant/AssistantHost";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }) }));
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock("expo-router", () => ({
  get router() {
    return mockRouter;
  },
}));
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
let mockMessages: { role: string; content: string; cards?: unknown[] }[] = [];
let mockSending = false;
let mockOnSaved: ((i: { conversationId: string }) => void) | undefined;
jest.mock("@/hooks/useAssistant", () => ({
  useAssistantAvailable: () => mockAvailable,
  useAssistantAccess: () => ({ available: mockAvailable, consented: mockConsented, agree: mockAgree }),
  useAssistant: (opts?: { onSaved?: (i: { conversationId: string }) => void }) => {
    mockOnSaved = opts?.onSaved;
    return {
      messages: mockMessages,
      sending: mockSending,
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
function tree(width?: number, page = false) {
  return (
    <AssistantHostProvider viewportWidthForTest={width}>
      {/* The /assistant route, when it is the current page. */}
      {page ? <AssistantPageSlot /> : null}
      <AssistantDockSlot />
      <Probe />
    </AssistantHostProvider>
  );
}
function render(width?: number, page = false) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(tree(width, page));
  });
  mounted.push(r);
  return r;
}
function rerender(r: TestRenderer.ReactTestRenderer, width?: number, page = false) {
  act(() => r.update(tree(width, page)));
}
function pressKey(init: KeyboardEventInit) {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => void window.dispatchEvent(e));
  return e;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
beforeEach(() => {
  jest.clearAllMocks();
  mockAvailable = true;
  mockConsented = true;
  mockError = null;
  mockConversationId = undefined;
  mockMessages = [];
  mockSending = false;
  sheetProps = {};
  sessionStorage.clear();
  localStorage.clear();
  document.body.innerHTML = "";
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
    it("is 560 wide, has its own header and the composer right under the latest message (F1, 2026-12-09)", () => {
      const r = render();
      act(() => host!.newChat());
      expect(sheetProps.maxWidth).toBe(560);
      expect(sheetProps.hideHeader).toBe(true);
      expect(sheetProps.bare).toBe(true);
      expect(sheetProps.footer).toBeUndefined();
      expect(byId(r, "assistant-input").length).toBeGreaterThan(0);
      // Inside the scrolling transcript, after the messages, not pinned to the bottom.
      const transcript = byId(r, "assistant-transcript")[0];
      expect(transcript.findAll((n) => n.props.testID === "assistant-input").length).toBeGreaterThan(0);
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

  describe("resume rule (slice 4)", () => {
    it("resume() with nothing running starts an empty new chat", () => {
      const r = render();
      act(() => host!.resume());
      expect(mockReset).toHaveBeenCalled();
      expect(mockOpen).not.toHaveBeenCalled();
      expect(panels(r).length).toBeGreaterThan(0);
    });

    it("resume() reopens the running chat when its last message is recent", () => {
      mockConversationId = "c9";
      const r = render();
      // The user sends: that is activity.
      mockMessages = [{ role: "user", content: "szia" }];
      mockSending = true;
      rerender(r);
      mockSending = false;
      mockMessages = [...mockMessages, { role: "assistant", content: "szia!" }];
      rerender(r);
      mockReset.mockClear();
      act(() => host!.resume());
      expect(mockReset).not.toHaveBeenCalled();
      expect(mockOpen).not.toHaveBeenCalled();
      expect(panels(r).length).toBeGreaterThan(0);
      expect(host!.current).toEqual({ title: undefined });
    });

    it("resume() starts a new chat when the running chat went quiet 30 minutes ago", () => {
      jest.useFakeTimers({ now: Date.parse("2026-12-07T12:00:00Z") });
      try {
        mockConversationId = "c9";
        const r = render();
        mockMessages = [{ role: "user", content: "szia" }];
        mockSending = true;
        rerender(r);
        mockSending = false;
        rerender(r);
        expect(host!.current).not.toBeNull();
        // The pill drops its "in progress" state by itself when the window passes.
        act(() => void jest.advanceTimersByTime(31 * 60_000));
        mockReset.mockClear();
        expect(host!.current).toBeNull();
        act(() => host!.resume());
        expect(mockReset).toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it("a chat opened from the list counts as running only if it was updated in the last 30 minutes", () => {
      mockList = [
        { id: "fresh", title: "Friss", updatedAt: new Date(Date.now() - 5 * 60_000) },
        { id: "old", title: "Régi", updatedAt: new Date(Date.now() - 3 * 60 * 60_000) },
      ];
      mockMessages = [{ role: "user", content: "x" }];
      mockConversationId = "old";
      const r = render();
      expect(host!.current).toBeNull();
      mockConversationId = "fresh";
      rerender(r);
      expect(host!.current).toEqual({ title: "Friss" });
    });

    it("after a reload (web) resume() reopens the chat remembered in sessionStorage if it is recent", () => {
      sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: "c2", at: Date.now() - 60_000 }));
      render();
      expect(host!.current).toEqual({ title: "Kettő" });
      act(() => host!.resume());
      expect(mockOpen).toHaveBeenCalledWith("c2");
      expect(mockReset).not.toHaveBeenCalled();
    });

    it("ignores a remembered chat older than 30 minutes", () => {
      sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: "c2", at: Date.now() - 31 * 60_000 }));
      render();
      act(() => host!.resume());
      expect(mockOpen).not.toHaveBeenCalled();
      expect(mockReset).toHaveBeenCalled();
    });

    it("remembers the running chat in sessionStorage after activity, and forgets it on a new chat", () => {
      mockConversationId = "c9";
      const r = render();
      mockMessages = [{ role: "user", content: "szia" }];
      mockSending = true;
      rerender(r);
      expect(JSON.parse(sessionStorage.getItem("invohub.assistant.current")!).id).toBe("c9");
      act(() => host!.newChat());
      expect(sessionStorage.getItem("invohub.assistant.current")).toBeNull();
    });

    it("ask(text) sends into the running chat instead of starting a new one", () => {
      mockConversationId = "c9";
      const r = render();
      mockMessages = [{ role: "user", content: "szia" }];
      mockSending = true;
      rerender(r);
      mockSending = false;
      rerender(r);
      mockReset.mockClear();
      act(() => host!.ask("és a múlt hónap?"));
      expect(mockReset).not.toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledWith("és a múlt hónap?");
    });

    it("ask(text) after a reload opens the remembered chat first, then sends", async () => {
      sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: "c2", at: Date.now() - 60_000 }));
      mockOpen.mockResolvedValueOnce(undefined);
      render();
      await act(async () => host!.ask("folytasd"));
      expect(mockOpen).toHaveBeenCalledWith("c2");
      expect(mockSend).toHaveBeenCalledWith("folytasd");
      expect(mockReset).not.toHaveBeenCalled();
    });
  });

  describe("review fixes", () => {
    function runningChat(r: TestRenderer.ReactTestRenderer) {
      mockMessages = [{ role: "user", content: "szia" }];
      mockSending = true;
      rerender(r);
    }

    it("ask(text) while an answer is still on its way does not send a second request: the text waits in the composer", () => {
      mockConversationId = "c9";
      const r = render();
      runningChat(r); // still sending
      act(() => host!.ask("és még?"));
      expect(mockSend).not.toHaveBeenCalled();
      expect(byId(r, "assistant-input")[0].props.value).toBe("és még?");
    });

    it("a remembered chat that is no longer in the saved list is not resumed", () => {
      sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: "deleted", at: Date.now() - 60_000 }));
      render();
      expect(host!.current).toBeNull();
      act(() => host!.resume());
      expect(mockOpen).not.toHaveBeenCalled();
      expect(mockReset).toHaveBeenCalled();
    });

    it("deleting the running chat forgets it", async () => {
      mockConversationId = "c1";
      const r = render();
      runningChat(r);
      expect(sessionStorage.getItem("invohub.assistant.current")).toBeTruthy();
      act(() => host!.resume());
      const dialog = r.root.findByType(AssistantDialog);
      await act(async () => dialog.props.onDelete("c1"));
      expect(sessionStorage.getItem("invohub.assistant.current")).toBeNull();
    });

    it("a chat that the server says is gone is forgotten", () => {
      sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: "c2", at: Date.now() - 60_000 }));
      const r = render();
      mockError = "conversation_gone";
      rerender(r);
      expect(sessionStorage.getItem("invohub.assistant.current")).toBeNull();
      expect(host!.current).toBeNull();
    });

    it("askSecret also forgets the previous running chat", () => {
      sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: "c2", at: Date.now() - 60_000 }));
      render();
      act(() => host!.askSecret("jelszavam: hunter2hunter2"));
      expect(host!.current).toBeNull();
      expect(sessionStorage.getItem("invohub.assistant.current")).toBeNull();
    });

    it("openWith with secret-looking text shows the secret warning and sends nothing", () => {
      const r = render();
      act(() => host!.openWith({ prompt: "jelszavam: hunter2hunter2" }));
      expect(mockSend).not.toHaveBeenCalled();
      expect(byId(r, "assistant-secret-blocked").length).toBeGreaterThan(0);
    });

    it("Cmd/Ctrl+K does not close the assistant from under another dialog opened on top of it", () => {
      const r = render();
      act(() => host!.newChat());
      for (let i = 0; i < 2; i++) {
        const el = document.createElement("div");
        el.setAttribute("aria-modal", "true");
        document.body.appendChild(el);
      }
      pressKey({ key: "k", metaKey: true });
      expect(panels(r).length).toBeGreaterThan(0);
    });
  });

  describe("openWith (prefill, never sends)", () => {
    it("opens an empty new chat with the prompt in the composer and sends nothing", () => {
      const r = render();
      act(() => host!.openWith({ prompt: "Hogyan kapcsolom be a NAV-ot?" }));
      expect(mockReset).toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
      expect(byId(r, "assistant-input")[0].props.value).toBe("Hogyan kapcsolom be a NAV-ot?");
    });

    it("the same prompt twice fills the composer again (after the user cleared it)", () => {
      const r = render();
      act(() => host!.openWith({ prompt: "Kérdés" }));
      act(() => byId(r, "assistant-input")[0].props.onChangeText(""));
      expect(byId(r, "assistant-input")[0].props.value).toBe("");
      act(() => host!.openWith({ prompt: "Kérdés" }));
      expect(byId(r, "assistant-input")[0].props.value).toBe("Kérdés");
    });

    it("ignores a blank prompt beyond opening the chat", () => {
      const r = render();
      act(() => host!.openWith({ prompt: "   " }));
      expect(byId(r, "assistant-input")[0].props.value).toBe("");
    });
  });

  describe("Cmd/Ctrl+K", () => {
    it("opens the dialog (resume rule) and pressing it again closes it", () => {
      const r = render();
      const e = pressKey({ key: "k", metaKey: true });
      expect(e.defaultPrevented).toBe(true);
      expect(panels(r).length).toBeGreaterThan(0);
      pressKey({ key: "k", ctrlKey: true });
      expect(panels(r)).toHaveLength(0);
    });

    it("does nothing while another modal dialog is open", () => {
      const r = render();
      const other = document.createElement("div");
      other.setAttribute("aria-modal", "true");
      document.body.appendChild(other);
      const e = pressKey({ key: "k", metaKey: true });
      expect(e.defaultPrevented).toBe(false);
      expect(panels(r)).toHaveLength(0);
    });

    it("ignores plain K and other modifiers", () => {
      const r = render();
      pressKey({ key: "k" });
      pressKey({ key: "k", metaKey: true, shiftKey: true });
      expect(panels(r)).toHaveLength(0);
    });

    it("does nothing when the assistant is off", () => {
      mockAvailable = false;
      const r = render();
      const e = pressKey({ key: "k", metaKey: true });
      expect(e.defaultPrevented).toBe(false);
      expect(panels(r)).toHaveLength(0);
    });
  });

  describe("docked side panel", () => {
    const docks = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((n) => typeof n.type === "string" && n.props.testID === "assistant-dock");

    const pages = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((n) => typeof n.type === "string" && n.props.testID === "assistant-page");

    it("under 1280 px it is the centred dialog, with the expand button", () => {
      const r = render(1279);
      act(() => host!.newChat());
      expect(docks(r)).toHaveLength(0);
      expect(sheetProps.open).toBe(true);
      expect(byId(r, "assistant-expand").length).toBeGreaterThan(0);
    });

    it("from 1280 px it opens as the right-side panel (no dock preference needed)", () => {
      const r = render(1440);
      act(() => host!.newChat());
      // No centred dialog (the Sheet is not rendered at all).
      expect(sheetProps.open).toBeUndefined();
      expect(docks(r)).toHaveLength(1);
      expect(docks(r)[0].props.role).toBe("complementary");
      expect(byId(r, "assistant-input").length).toBeGreaterThan(0);
    });

    it("falls back to the dialog when the window gets narrower than 1280 px", () => {
      const r = render(1440);
      act(() => host!.newChat());
      rerender(r, 1100);
      expect(docks(r)).toHaveLength(0);
      expect(sheetProps.open).toBe(true);
    });

    it("renders nothing in the slot while closed", () => {
      const r = render(1440);
      expect(docks(r)).toHaveLength(0);
      act(() => host!.newChat());
      act(() => byId(r, "assistant-close")[0].props.onPress());
      expect(docks(r)).toHaveLength(0);
    });

    it("the AI button toggles: opens by the resume rule, closes when open", () => {
      const r = render(1440);
      expect(host!.isOpen).toBe(false);
      act(() => host!.toggle());
      expect(host!.isOpen).toBe(true);
      expect(docks(r)).toHaveLength(1);
      act(() => host!.toggle());
      expect(host!.isOpen).toBe(false);
      expect(docks(r)).toHaveLength(0);
    });

    it("expand goes to the full page; there the dialog fills the page with the chat list", () => {
      const r = render(1440);
      act(() => host!.newChat());
      act(() => byId(r, "assistant-expand")[0].props.onPress());
      expect(mockRouter.push).toHaveBeenCalledWith("/assistant");
      rerender(r, 1440, true); // the route renders the page slot
      expect(docks(r)).toHaveLength(0);
      expect(pages(r)).toHaveLength(1);
      expect(byId(r, "assistant-chat-rail").length).toBeGreaterThan(0);
      expect(byId(r, "assistant-expand")).toHaveLength(0);
    });

    it("collapse leaves the page and keeps the panel open; close leaves and closes", () => {
      const r = render(1440, true);
      expect(pages(r)).toHaveLength(1);
      act(() => byId(r, "assistant-collapse")[0].props.onPress());
      expect(mockRouter.back).toHaveBeenCalled();
      rerender(r, 1440, false);
      expect(docks(r)).toHaveLength(1);

      rerender(r, 1440, true);
      mockRouter.canGoBack.mockReturnValueOnce(false);
      act(() => byId(r, "assistant-close")[0].props.onPress());
      expect(mockRouter.replace).toHaveBeenCalledWith("/dashboard");
      rerender(r, 1440, false);
      expect(docks(r)).toHaveLength(0);
      expect(host!.isOpen).toBe(false);
    });

    it("opening the page directly (menu) shows it open even when the panel was closed, consent gate included", () => {
      mockConsented = false;
      const r = render(1440, true);
      expect(pages(r)).toHaveLength(1);
      expect(byId(r, "assistant-input")).toHaveLength(0);
    });

    // PR 176 known limitation: moving the dialog (panel <-> full page) puts it in another place
    // of the tree, so React remounts it. What the user typed must survive that.
    let onPage = false;
    const toggleDock = (r: TestRenderer.ReactTestRenderer) => {
      onPage = !onPage;
      rerender(r, 1440, onPage);
    };
    beforeEach(() => {
      onPage = false;
    });
    const typeIn = (r: TestRenderer.ReactTestRenderer, id: string, v: string) => act(() => byId(r, id)[0].props.onChangeText(v));
    const valueOf = (r: TestRenderer.ReactTestRenderer, id: string) => byId(r, id)[0].props.value;

    it("keeps the half-typed composer draft when going to the full page and back", () => {
      const r = render(1440);
      act(() => host!.newChat());
      typeIn(r, "assistant-input", "Számlázz Nagy Bendegúznak");
      toggleDock(r);
      expect(pages(r)).toHaveLength(1);
      expect(valueOf(r, "assistant-input")).toBe("Számlázz Nagy Bendegúznak");
      typeIn(r, "assistant-input", "Számlázz Nagy Bendegúznak 2 órát");
      toggleDock(r);
      expect(docks(r)).toHaveLength(1);
      expect(valueOf(r, "assistant-input")).toBe("Számlázz Nagy Bendegúznak 2 órát");
    });

    it("keeps the user's edit of a prefilled prompt instead of refilling the prefill", () => {
      const r = render(1440);
      act(() => host!.openWith({ prompt: "Mennyi a kintlévőségem?" }));
      typeIn(r, "assistant-input", "Mennyi a kintlévőségem decemberben?");
      toggleDock(r);
      expect(valueOf(r, "assistant-input")).toBe("Mennyi a kintlévőségem decemberben?");
    });

    it("a new chat still starts with an empty composer after a dock toggle", () => {
      const r = render(1440);
      act(() => host!.openWith({ prompt: "Első" }));
      toggleDock(r);
      act(() => host!.openWith({ prompt: "Második" }));
      expect(valueOf(r, "assistant-input")).toBe("Második");
    });

    it("keeps what was typed into a live invoice form card when docking", () => {
      mockConversationId = "c1";
      mockMessages = [
        { role: "user", content: "számla" },
        {
          role: "assistant",
          content: "",
          cards: [
            {
              type: "form", kind: "invoiceDraft", formId: "f1", mode: "create", documentType: "invoice",
              values: {
                partner: { mode: "saved", clientId: "p1", name: "Nagy Bendegúz", detail: "Gödöllő" },
                lineItems: [{ description: "Könyvelés", quantity: 2, unit: "óra", unitPrice: 15000, vat: "27" }],
                issueDate: "2026-12-07", dueDate: "2026-12-15", paymentMethod: "transfer", currency: "HUF",
              },
              missing: [], options: invoiceFormContext({}), dueDateSource: "account",
            },
          ],
        },
      ] as never;
      const r = render(1440);
      act(() => host!.openChat("c1"));
      typeIn(r, "assistant-form-line-0-description", "Bérszámfejtés");
      act(() => byId(r, "assistant-form-add-line")[0].props.onPress());
      typeIn(r, "assistant-form-line-1-description", "Tanácsadás");
      toggleDock(r);
      expect(pages(r)).toHaveLength(1);
      expect(valueOf(r, "assistant-form-line-0-description")).toBe("Bérszámfejtés");
      expect(valueOf(r, "assistant-form-line-1-description")).toBe("Tanácsadás");
      // A cancelled form stays cancelled.
      act(() => byId(r, "assistant-form-cancel")[0].props.onPress());
      toggleDock(r);
      expect(byId(r, "assistant-form-card")).toHaveLength(0);
      expect(byId(r, "assistant-form-superseded").length).toBeGreaterThan(0);
    });

    it("a form at the same place in another chat does not inherit the first chat's edits", () => {
      const formMessages = (id: string) => [
        { role: "user", content: "számla" },
        {
          role: "assistant",
          content: "",
          cards: [
            {
              type: "form", kind: "invoiceDraft", formId: id, mode: "create", documentType: "invoice",
              values: {
                partner: { mode: "saved", clientId: "p1", name: "Nagy Bendegúz", detail: "Gödöllő" },
                lineItems: [{ description: "Könyvelés", quantity: 2, unit: "óra", unitPrice: 15000, vat: "27" }],
                issueDate: "2026-12-07", dueDate: "2026-12-15", paymentMethod: "transfer", currency: "HUF",
              },
              missing: [], options: invoiceFormContext({}), dueDateSource: "account",
            },
          ],
        },
      ] as never;
      mockConversationId = "c1";
      mockMessages = formMessages("f1");
      const r = render(1440);
      act(() => host!.openChat("c1"));
      typeIn(r, "assistant-form-line-0-description", "Bérszámfejtés");
      mockConversationId = "c2";
      mockMessages = formMessages("f2");
      act(() => host!.openChat("c2"));
      rerender(r, 1440); // the mocked hook only reports the new chat on the next render
      expect(valueOf(r, "assistant-form-line-0-description")).toBe("Könyvelés");
    });

    it("Cmd/Ctrl+K toggles the docked panel too", () => {
      const r = render(1440);
      pressKey({ key: "k", metaKey: true });
      expect(docks(r)).toHaveLength(1);
      pressKey({ key: "k", metaKey: true });
      expect(docks(r)).toHaveLength(0);
    });
  });
});
