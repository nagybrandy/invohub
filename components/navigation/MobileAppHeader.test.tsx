// components/navigation/MobileAppHeader.test.tsx
// Phone header: account button, search icon, bell; the search icon expands a
// full-width field with a close button.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { MobileAppHeader } from "@/components/navigation/MobileAppHeader";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ foreground: "#000", primary: "#00f" }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
for (const m of ["box", "pressable", "text"]) jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/navigation/GlobalSearchField", () => ({
  GlobalSearchField: (props: { variant: string; autoFocus?: boolean; onClose?: () => void }) => {
    const { Pressable, Text } = require("@/__tests__/mocks/gluestack-ui");
    return (
      <Pressable testID="stub-search" onPress={props.onClose}>
        <Text>{`${props.variant}:${String(props.autoFocus)}`}</Text>
      </Pressable>
    );
  },
}));
jest.mock("@/components/navigation/NotificationBell", () => ({
  NotificationBell: (props: { unreadCount: number; onPress: () => void }) => {
    const { Pressable, Text } = require("@/__tests__/mocks/gluestack-ui");
    return (
      <Pressable testID="stub-bell" onPress={props.onPress}>
        <Text>{String(props.unreadCount)}</Text>
      </Pressable>
    );
  },
}));

let mockHost: Record<string, unknown> | null = null;
jest.mock("@/components/assistant/AssistantHost", () => ({ useAssistantHost: () => mockHost }));
beforeEach(() => {
  mockHost = null;
});

function render() {
  const onOpenNotifications = jest.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <MobileAppHeader
        accountMenu={<></>}
        unreadCount={6}
        onOpenNotifications={onOpenNotifications}
      />,
    );
  });
  return { tree, onOpenNotifications };
}

describe("MobileAppHeader", () => {
  it("is a 56px surface bar with a line underneath", () => {
    const { tree } = render();
    const bar = tree.root.findByProps({ testID: "mobile-app-header" });
    expect(bar.props.className).toContain("h-14");
    expect(bar.props.className).toContain("bg-surface");
    expect(bar.props.className).toContain("border-b border-line");
  });

  it("shows the account menu slot, a search icon button and the bell with the real count", () => {
    const { tree } = render();
    expect(tree.root.findByProps({ testID: "mobile-search-button" }).props.accessibilityLabel).toBe("shell.search.open");
    expect(tree.root.findByProps({ testID: "stub-bell" })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain("6");
    expect(tree.root.findAllByProps({ testID: "stub-search" })).toHaveLength(0);
  });

  it("the search button is a 40x40 touch target", () => {
    const { tree } = render();
    expect(tree.root.findByProps({ testID: "mobile-search-button" }).props.className).toContain("h-10 w-10");
  });

  it("opens the notifications from the bell", () => {
    const { tree, onOpenNotifications } = render();
    act(() => tree.root.findByProps({ testID: "stub-bell" }).props.onPress());
    expect(onOpenNotifications).toHaveBeenCalledTimes(1);
  });

  it("the search icon turns the bar into a full-width focused search field; closing brings the bar back", () => {
    const { tree } = render();
    act(() => tree.root.findByProps({ testID: "mobile-search-button" }).props.onPress());
    expect(JSON.stringify(tree.toJSON())).toContain("phone:true");
    expect(tree.root.findAllByProps({ testID: "mobile-search-button" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "stub-bell" })).toHaveLength(0);
    act(() => tree.root.findByProps({ testID: "stub-search" }).props.onPress());
    expect(tree.root.findByProps({ testID: "mobile-search-button" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "stub-bell" })).toBeTruthy();
  });

  it("has no logo, language switcher or theme toggle", () => {
    const json = JSON.stringify(render().tree.toJSON()).toLowerCase();
    for (const gone of ["language", "theme", "brandlogo"]) expect(json).not.toContain(gone);
  });

  describe("assistant pill", () => {
    it("shows a 44 px prompt pill between the account button and the search icon, and opens the assistant by the resume rule", () => {
      const resume = jest.fn();
      const newChat = jest.fn();
      mockHost = { available: true, current: null, resume, newChat };
      const { tree } = render();
      const pill = tree.root.findAllByProps({ testID: "mobile-assistant-pill" })[0];
      expect(pill.props.accessibilityRole).toBe("button");
      expect(pill.props.accessibilityLabel).toBe("assistant.topbar.label");
      expect(pill.props.className).toContain("rounded-full");
      expect(pill.props.className).toContain("h-11");
      expect(pill.props.className).not.toContain("h-10");
      act(() => pill.props.onPress());
      expect(resume).toHaveBeenCalled();
      expect(newChat).not.toHaveBeenCalled();
      expect(tree.root.findAllByProps({ testID: "mobile-assistant-pill-dot" })).toHaveLength(0);
      expect(tree.root.findByProps({ testID: "mobile-search-button" })).toBeTruthy();
      expect(tree.root.findByProps({ testID: "stub-bell" })).toBeTruthy();
    });

    it("with a conversation in progress shows its title and a dot, and says so to screen readers", () => {
      mockHost = { available: true, current: { title: "Számla Nagy Bendegúznak" }, resume: jest.fn(), newChat: jest.fn() };
      const { tree } = render();
      const pill = tree.root.findAllByProps({ testID: "mobile-assistant-pill" })[0];
      expect(JSON.stringify(tree.toJSON())).toContain("Számla Nagy Bendegúznak");
      expect(tree.root.findAllByProps({ testID: "mobile-assistant-pill-dot" }).length).toBeGreaterThan(0);
      expect(pill.props.accessibilityLabel).toBe("assistant.launcher.resumeLabel");
    });

    it("an untitled conversation in progress shows the in-progress label", () => {
      mockHost = { available: true, current: {}, resume: jest.fn(), newChat: jest.fn() };
      const { tree } = render();
      expect(JSON.stringify(tree.toJSON())).toContain("assistant.launcher.inProgress");
      expect(tree.root.findAllByProps({ testID: "mobile-assistant-pill-dot" }).length).toBeGreaterThan(0);
    });

    it("is absent when the assistant is off or there is no host", () => {
      mockHost = { available: false, newChat: jest.fn() };
      expect(render().tree.root.findAllByProps({ testID: "mobile-assistant-pill" })).toHaveLength(0);
      mockHost = null;
      expect(render().tree.root.findAllByProps({ testID: "mobile-assistant-pill" })).toHaveLength(0);
    });
  });
});
