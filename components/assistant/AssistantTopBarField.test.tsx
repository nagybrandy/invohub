// The top-bar prompt field: Enter starts a NEW chat with the typed text, focus shows the recent
// chats (hidden while typing), arrow keys / Enter / Esc, secret text is not sent, and the
// "Beszélgetések" button opens the list.
import TestRenderer, { act } from "react-test-renderer";
import { AssistantTopBarField, isFocusShortcut } from "@/components/assistant/AssistantTopBarField";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
for (const m of ["box", "hstack", "text", "pressable", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#000", muted: "#666", foreground: "#111" }) }));

const recent = Array.from({ length: 7 }, (_, i) => ({ id: `c${i}`, title: i === 6 ? null : `Chat ${i}`, updatedAt: new Date(2026, 11, 5, 10, i) }));

function setup(over: Partial<React.ComponentProps<typeof AssistantTopBarField>> = {}) {
  const props = { recent, onAsk: jest.fn(), onSecret: jest.fn(), onOpenChat: jest.fn(), onNewChat: jest.fn(), onAllChats: jest.fn(), ...over };
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantTopBarField {...props} />);
  });
  return { r, props };
}
const first = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id })[0];
const hosts = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => typeof n.type === "string" && n.props.testID === id);
const type = (r: TestRenderer.ReactTestRenderer, text: string) => act(() => first(r, "assistant-topbar-input").props.onChangeText(text));
const key = (r: TestRenderer.ReactTestRenderer, k: string) => act(() => first(r, "assistant-topbar-input").props.onKeyPress({ nativeEvent: { key: k } }));
const focus = (r: TestRenderer.ReactTestRenderer) => act(() => first(r, "assistant-topbar-input").props.onFocus());

describe("AssistantTopBarField", () => {
  it("is a combobox input with the placeholder, a label and the shortcut hint", () => {
    const { r } = setup();
    const input = first(r, "assistant-topbar-input");
    expect(input.props.placeholder).toBe("assistant.topbar.placeholder");
    expect(input.props.accessibilityLabel).toBe("assistant.topbar.label");
    expect(input.props.role).toBe("combobox");
    expect(input.props["aria-expanded"]).toBe(false);
  });

  it("Enter with text starts a NEW chat with that text and clears the field", () => {
    const { r, props } = setup();
    type(r, "  mennyi az árfolyam?  ");
    act(() => first(r, "assistant-topbar-input").props.onSubmitEditing());
    expect(props.onAsk).toHaveBeenCalledWith("mennyi az árfolyam?");
    expect(props.onOpenChat).not.toHaveBeenCalled();
    expect(first(r, "assistant-topbar-input").props.value).toBe("");
  });

  it("ignores Enter on blank text", () => {
    const { r, props } = setup();
    type(r, "   ");
    act(() => first(r, "assistant-topbar-input").props.onSubmitEditing());
    expect(props.onAsk).not.toHaveBeenCalled();
  });

  it("secret-looking text is not sent: it goes to onSecret and is cleared from the field", () => {
    const { r, props } = setup();
    type(r, "a jelszavam: hunter2hunter2");
    act(() => first(r, "assistant-topbar-input").props.onSubmitEditing());
    expect(props.onAsk).not.toHaveBeenCalled();
    expect(props.onSecret).toHaveBeenCalledWith("a jelszavam: hunter2hunter2");
  });

  describe("recent chats dropdown", () => {
    it("opens on focus with at most 5 recent chats, then the new / all actions", () => {
      const { r } = setup();
      expect(hosts(r, "assistant-topbar-list")).toHaveLength(0);
      focus(r);
      expect(hosts(r, "assistant-topbar-list")).toHaveLength(1);
      expect(hosts(r, "assistant-topbar-option")).toHaveLength(5);
      expect(first(r, "assistant-topbar-new")).toBeTruthy();
      expect(first(r, "assistant-topbar-all")).toBeTruthy();
      expect(first(r, "assistant-topbar-input").props["aria-expanded"]).toBe(true);
    });

    it("hides while typing (the text is a question, not a filter) and returns when cleared", () => {
      const { r } = setup();
      focus(r);
      type(r, "a");
      expect(hosts(r, "assistant-topbar-list")).toHaveLength(0);
      type(r, "");
      expect(hosts(r, "assistant-topbar-list")).toHaveLength(1);
    });

    it("a row opens that chat; the actions start a new chat / open the list", () => {
      const { r, props } = setup();
      focus(r);
      act(() => first(r, "assistant-topbar-option").props.onPress());
      expect(props.onOpenChat).toHaveBeenCalled();
      focus(r);
      act(() => first(r, "assistant-topbar-new").props.onPress());
      expect(props.onNewChat).toHaveBeenCalled();
      focus(r);
      act(() => first(r, "assistant-topbar-all").props.onPress());
      expect(props.onAllChats).toHaveBeenCalled();
    });

    it("ArrowDown moves the highlight and Enter opens the highlighted chat", () => {
      const { r, props } = setup();
      focus(r);
      key(r, "ArrowDown");
      key(r, "ArrowDown");
      act(() => first(r, "assistant-topbar-input").props.onSubmitEditing());
      expect(props.onOpenChat).toHaveBeenCalledWith("c1");
      expect(props.onAsk).not.toHaveBeenCalled();
    });

    it("ArrowUp from the first row wraps to the last action; Escape closes the list", () => {
      const { r } = setup();
      focus(r);
      key(r, "ArrowDown");
      key(r, "ArrowUp");
      expect(first(r, "assistant-topbar-all").props.accessibilityState).toMatchObject({ selected: true });
      key(r, "Escape");
      expect(hosts(r, "assistant-topbar-list")).toHaveLength(0);
    });

    it("shows the untitled label for a chat without a title", () => {
      const { r } = setup({ recent: [recent[6]] });
      focus(r);
      expect(JSON.stringify(r.toJSON())).toContain("assistant.chats.untitled");
    });

    it("with no saved chats it still offers the new-conversation action", () => {
      const { r } = setup({ recent: [] });
      focus(r);
      expect(hosts(r, "assistant-topbar-option")).toHaveLength(0);
      expect(first(r, "assistant-topbar-new")).toBeTruthy();
    });
  });

  it("has no separate conversations button: the dropdown's 'all chats' row covers it", () => {
    const { r } = setup();
    expect(r.root.findAllByProps({ testID: "assistant-topbar-chats" })).toHaveLength(0);
  });

  it("looks like an AI prompt, not like the search field: a tinted pill without a strong border", () => {
    const { r } = setup();
    const box = first(r, "assistant-topbar-box");
    expect(box.props.className).toContain("bg-primary-wash");
    expect(box.props.className).toContain("rounded-full");
    expect(box.props.className).not.toContain("border-line-strong");
  });
});

describe("isFocusShortcut", () => {
  it("is Cmd+K or Ctrl+K only", () => {
    expect(isFocusShortcut({ key: "k", metaKey: true })).toBe(true);
    expect(isFocusShortcut({ key: "K", ctrlKey: true })).toBe(true);
    expect(isFocusShortcut({ key: "k" })).toBe(false);
    expect(isFocusShortcut({ key: "j", metaKey: true })).toBe(false);
    expect(isFocusShortcut({ key: "k", metaKey: true, altKey: true })).toBe(false);
  });
});
