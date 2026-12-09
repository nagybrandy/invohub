// The AI button beside the bell: the InvoHub AI mark, toggles the assistant, a dot while a chat is in progress.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { AssistantLauncherButton } from "@/components/assistant/AssistantLauncherButton";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
for (const m of ["box", "pressable", "text", "hstack"]) jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
let mockHost: Record<string, unknown> | null = null;
jest.mock("@/components/assistant/AssistantHost", () => ({ useAssistantHost: () => mockHost }));

function render() {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantLauncherButton />);
  });
  return r;
}
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => typeof n.type === "string" && n.props.testID === id);

describe("AssistantLauncherButton", () => {
  it("shows the InvoHub mark with AI in its corner and toggles the assistant", () => {
    const toggle = jest.fn();
    mockHost = { available: true, current: null, isOpen: false, toggle };
    const r = render();
    // The real InvoHub mark with "AI" in its top-right corner (owner pick B).
    expect(byId(r, "assistant-launcher-mark-logo").length).toBeGreaterThan(0);
    const label = byId(r, "assistant-launcher-mark-label")[0];
    expect(label.props.children).toBe("AI");
    expect(label.props.style.marginTop).toBeLessThan(0);
    const btn = byId(r, "assistant-launcher")[0];
    expect(btn.props.accessibilityLabel).toBe("assistant.launcher.button");
    expect(btn.props.accessibilityState).toEqual({ expanded: false });
    act(() => (r.root.findAll((n) => n.props.testID === "assistant-launcher" && typeof n.props.onPress === "function")[0].props.onPress()));
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(byId(r, "assistant-launcher-dot")).toHaveLength(0);
  });

  it("marks the open state and a conversation in progress", () => {
    mockHost = { available: true, current: { title: "Számla" }, isOpen: true, toggle: jest.fn() };
    const r = render();
    const btn = byId(r, "assistant-launcher")[0];
    expect(btn.props.accessibilityState).toEqual({ expanded: true });
    expect(btn.props.className).toContain("bg-primary-wash");
    expect(btn.props.accessibilityLabel).toBe("assistant.launcher.resumeLabel");
    expect(byId(r, "assistant-launcher-dot").length).toBeGreaterThan(0);
  });

  it("renders nothing when the assistant is off or there is no host", () => {
    mockHost = { available: false };
    expect(render().toJSON()).toBeNull();
    mockHost = null;
    expect(render().toJSON()).toBeNull();
  });
});
