// components/navigation/AppTopStrip.test.tsx
// The 56px desktop top bar holds the search field and the bell, nothing else.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { AppTopStrip } from "@/components/navigation/AppTopStrip";

jest.mock("@/components/navigation/GlobalSearchField", () => ({
  GlobalSearchField: (props: { variant: string }) => {
    const { Text } = require("@/__tests__/mocks/gluestack-ui");
    return <Text testID="stub-search">{props.variant}</Text>;
  },
}));
jest.mock("@/components/navigation/NotificationBell", () => ({
  NotificationBell: (props: { unreadCount: number; onPress: () => void; expanded?: boolean }) => {
    const { Pressable, Text } = require("@/__tests__/mocks/gluestack-ui");
    return (
      <Pressable testID="stub-bell" onPress={props.onPress}>
        <Text>{`${props.unreadCount}:${String(props.expanded)}`}</Text>
      </Pressable>
    );
  },
}));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
let mockHost: Record<string, unknown> | null = null;
let mockPathname = "/invoices";
const mockFieldProps: { current: Record<string, unknown> | null } = { current: null };
jest.mock("expo-router", () => ({ usePathname: () => mockPathname }));
jest.mock("@/components/assistant/AssistantHost", () => ({ useAssistantHost: () => mockHost }));
jest.mock("@/components/assistant/AssistantTopBarField", () => ({
  AssistantTopBarField: (props: Record<string, any>) => {
    mockFieldProps.current = props;
    const { Pressable, Text } = require("@/__tests__/mocks/gluestack-ui");
    return (
      <Pressable testID="stub-assistant-field" onPress={() => props.onAsk("hello")}>
        <Text>{`recent:${props.recent.length}`}</Text>
      </Pressable>
    );
  },
}));

function render(props: Partial<React.ComponentProps<typeof AppTopStrip>> = {}) {
  const onOpenNotifications = jest.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<AppTopStrip unreadCount={6} onOpenNotifications={onOpenNotifications} {...props} />);
  });
  return { tree, onOpenNotifications };
}

beforeEach(() => {
  mockHost = null;
  mockPathname = "/invoices";
});

describe("AppTopStrip", () => {
  it("is 56px high on the surface colour with a line underneath", () => {
    const { tree } = render();
    const bar = tree.root.findByProps({ testID: "app-topstrip" });
    expect(bar.props.className).toContain("h-14");
    expect(bar.props.className).toContain("bg-surface");
    expect(bar.props.className).toContain("border-b border-line");
  });

  it("contains the desktop search field and the bell with the real unread count", () => {
    const { tree } = render();
    expect(tree.root.findByProps({ testID: "stub-search" }).props.children).toBe("desktop");
    expect(JSON.stringify(tree.toJSON())).toContain("6:false");
  });

  it("opens the notifications from the bell", () => {
    const { tree, onOpenNotifications } = render();
    act(() => tree.root.findByProps({ testID: "stub-bell" }).props.onPress());
    expect(onOpenNotifications).toHaveBeenCalledTimes(1);
  });

  it("has no page title, breadcrumb, language, theme toggle or avatar", () => {
    const { tree } = render();
    const json = JSON.stringify(tree.toJSON());
    for (const gone of ["breadcrumb", "language", "theme", "avatar", "collapse", "user-menu", "account-switcher"]) {
      expect(json.toLowerCase()).not.toContain(gone);
    }
    // exactly two children: search + bell
    const bar = tree.root.findByProps({ testID: "app-topstrip" });
    const kids = (tree.toJSON() as { children: unknown[] }).children;
    expect(kids).toHaveLength(2);
    expect(bar).toBeTruthy();
  });

  it("passes the open state to the bell", () => {
    expect(JSON.stringify(render({ notificationsOpen: true }).tree.toJSON())).toContain("6:true");
  });

  describe("assistant entry (left side)", () => {
    const host = { available: true, recent: [{ id: "c1", title: "T", updatedAt: new Date() }], ask: jest.fn(), askSecret: jest.fn(), openChat: jest.fn(), openList: jest.fn(), showAllChats: jest.fn(), newChat: jest.fn() };

    it("renders the prompt field first, before the search and the bell, when the assistant is available", () => {
      mockHost = host;
      const { tree } = render();
      expect(tree.root.findAllByProps({ testID: "stub-assistant-field" }).length).toBeGreaterThan(0);
      expect(JSON.stringify(tree.toJSON())).toContain("recent:1");
      const json = JSON.stringify(tree.toJSON());
      expect(json.indexOf("recent:1")).toBeLessThan(json.indexOf("desktop"));
    });

    it("Enter in the field asks the host (a new chat with the text)", () => {
      mockHost = host;
      const { tree } = render();
      act(() => tree.root.findAllByProps({ testID: "stub-assistant-field" })[0].props.onPress());
      expect(host.ask).toHaveBeenCalledWith("hello");
    });

    it("renders no field and no placeholder when the assistant is off or there is no host", () => {
      mockHost = { ...host, available: false };
      expect(JSON.stringify(render().tree.toJSON())).not.toContain("stub-assistant-field");
      mockHost = null;
      const { tree } = render();
      expect(tree.root.findAllByProps({ testID: "stub-assistant-field" })).toHaveLength(0);
    });

    it("hides the top-bar prompt on Főoldal, where the page's own assistant card is the entry", () => {
      mockHost = host;
      mockPathname = "/dashboard";
      const { tree } = render();
      expect(tree.root.findAllByProps({ testID: "stub-assistant-field" })).toHaveLength(0);
      expect(tree.root.findByProps({ testID: "stub-search" })).toBeTruthy();
    });

    it("does not hand the field a separate conversations-list action", () => {
      mockHost = host;
      render();
      expect(mockFieldProps.current).not.toBeNull();
      expect(mockFieldProps.current).not.toHaveProperty("onOpenList");
    });

    it("still has search and bell and no breadcrumb", () => {
      mockHost = host;
      const { tree } = render();
      expect(tree.root.findByProps({ testID: "stub-search" })).toBeTruthy();
      expect(tree.root.findByProps({ testID: "stub-bell" })).toBeTruthy();
      expect(JSON.stringify(tree.toJSON()).toLowerCase()).not.toContain("breadcrumb");
    });
  });
});
