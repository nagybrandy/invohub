// The saved-chat list: grouping, client-side title filter, rename (save / cancel / validation),
// delete (always behind the confirm dialog), empty and no-result states.
import TestRenderer, { act } from "react-test-renderer";
import { ChatList } from "@/components/assistant/ChatList";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, opts?: Record<string, string>) => (opts?.title ? `${key}|${opts.title}` : key), i18n: { language: "hu" } }),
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
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#000", muted: "#666", destructive: "#f00", foreground: "#111" }) }));
jest.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: (props: any) => {
    const { View } = require("react-native");
    return props.open ? <View testID={props.testID} {...props} /> : null;
  },
}));
jest.mock("@/components/layout/OverflowMenu", () => ({
  OverflowMenu: (props: any) => {
    const { View } = require("react-native");
    return <View testID="row-menu" items={props.items} label={props.label} />;
  },
}));

const NOW = new Date(2026, 11, 5, 15, 0, 0);
const rows = [
  { id: "c1", title: "Árfolyam kérdés", updatedAt: new Date(2026, 11, 5, 14, 0, 0) },
  { id: "c2", title: "Kintlévőségek", updatedAt: new Date(2026, 11, 4, 9, 0, 0) },
  { id: "c3", title: null, updatedAt: new Date(2026, 10, 20, 9, 0, 0) },
];

function setup(overrides: Partial<React.ComponentProps<typeof ChatList>> = {}) {
  const props = {
    conversations: rows,
    activeId: "c1",
    now: NOW,
    onOpen: jest.fn(),
    onNew: jest.fn(),
    onRename: jest.fn().mockResolvedValue(undefined),
    onDelete: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<ChatList {...props} />);
  });
  return { r, props };
}
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const hosts = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => typeof n.type === "string" && n.props.testID === id);
const menuItems = (r: TestRenderer.ReactTestRenderer, index: number) => (hosts(r, "row-menu")[index].props.items as { label: string; onPress: () => void }[]);
const text = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

describe("ChatList", () => {
  it("groups rows into today / yesterday / earlier and shows the untitled label for a null title", () => {
    const { r } = setup();
    const t = text(r);
    expect(t).toContain("assistant.chats.groups.today");
    expect(t).toContain("assistant.chats.groups.yesterday");
    expect(t).toContain("assistant.chats.groups.earlier");
    expect(t).toContain("Árfolyam kérdés");
    expect(t).toContain("assistant.chats.untitled");
  });

  it("marks the active row and opens a row on press", () => {
    const { r, props } = setup();
    expect(byId(r, "chat-row-c1")[0].props.className).toContain("bg-primary-wash");
    expect(byId(r, "chat-row-c2")[0].props.className).not.toContain("bg-primary-wash");
    act(() => byId(r, "chat-row-c2")[0].props.onPress());
    expect(props.onOpen).toHaveBeenCalledWith("c2");
  });

  it("the new-conversation button calls onNew", () => {
    const { r, props } = setup();
    act(() => byId(r, "chat-new")[0].props.onPress());
    expect(props.onNew).toHaveBeenCalled();
  });

  it("filters by title on the client, ignoring case and diacritics, and shows a no-result state", () => {
    const { r } = setup();
    act(() => byId(r, "chat-search")[0].props.onChangeText("ARFOLYAM"));
    expect(byId(r, "chat-row-c1").length).toBeGreaterThan(0);
    expect(byId(r, "chat-row-c2")).toHaveLength(0);
    act(() => byId(r, "chat-search")[0].props.onChangeText("zzz"));
    expect(byId(r, "chat-row-c1")).toHaveLength(0);
    expect(text(r)).toContain("assistant.chats.searchEmpty");
  });

  it("shows the empty state when there are no chats", () => {
    const { r } = setup({ conversations: [] });
    expect(text(r)).toContain("assistant.chats.empty");
    expect(byId(r, "chat-search")).toHaveLength(0);
  });

  it("states that chats are kept until deleted", () => {
    expect(text(setup().r)).toContain("assistant.chats.retention");
  });

  describe("rename", () => {
    it("Rename turns the row into an input with the title; Enter saves the trimmed title", async () => {
      const { r, props } = setup();
      act(() => menuItems(r, 0)[0].onPress());
      const input = byId(r, "chat-rename-input")[0];
      expect(input.props.defaultValue ?? input.props.value).toBe("Árfolyam kérdés");
      act(() => input.props.onChangeText("  Új név  "));
      await act(async () => {
        await byId(r, "chat-rename-input")[0].props.onSubmitEditing();
      });
      expect(props.onRename).toHaveBeenCalledWith("c1", "Új név");
      expect(byId(r, "chat-rename-input")).toHaveLength(0);
    });

    it("Escape cancels without saving", () => {
      const { r, props } = setup();
      act(() => menuItems(r, 0)[0].onPress());
      act(() => byId(r, "chat-rename-input")[0].props.onKeyPress({ nativeEvent: { key: "Escape" } }));
      expect(props.onRename).not.toHaveBeenCalled();
      expect(byId(r, "chat-rename-input")).toHaveLength(0);
    });

    it("rejects an empty or over-80-character name", async () => {
      const { r, props } = setup();
      act(() => menuItems(r, 0)[0].onPress());
      act(() => byId(r, "chat-rename-input")[0].props.onChangeText("   "));
      await act(async () => {
        await byId(r, "chat-rename-input")[0].props.onSubmitEditing();
      });
      act(() => byId(r, "chat-rename-input")[0].props.onChangeText("x".repeat(81)));
      await act(async () => {
        await byId(r, "chat-rename-input")[0].props.onSubmitEditing();
      });
      expect(props.onRename).not.toHaveBeenCalled();
    });
  });

  describe("delete", () => {
    it("Delete only opens the confirm dialog naming the chat; nothing is deleted yet", () => {
      const { r, props } = setup();
      act(() => menuItems(r, 0)[1].onPress());
      const dialog = byId(r, "chat-delete-confirm")[0];
      expect(dialog.props.message).toBe("assistant.chats.delete.body|Árfolyam kérdés");
      expect(dialog.props.destructive).toBe(true);
      expect(props.onDelete).not.toHaveBeenCalled();
    });

    it("confirming deletes that chat and closes the dialog", async () => {
      const { r, props } = setup();
      act(() => menuItems(r, 1)[1].onPress());
      await act(async () => {
        await byId(r, "chat-delete-confirm")[0].props.onConfirm();
      });
      expect(props.onDelete).toHaveBeenCalledWith("c2");
      expect(hosts(r, "chat-delete-confirm")).toHaveLength(0);
    });

    it("cancelling closes the dialog without deleting", () => {
      const { r, props } = setup();
      act(() => menuItems(r, 0)[1].onPress());
      act(() => byId(r, "chat-delete-confirm")[0].props.onCancel());
      expect(props.onDelete).not.toHaveBeenCalled();
      expect(hosts(r, "chat-delete-confirm")).toHaveLength(0);
    });
  });
});
