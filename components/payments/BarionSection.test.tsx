import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});

import { BarionSection } from "@/components/payments/BarionSection";

const base = { configured: true, connected: false, enabled: false, payee: null, active: false };

function render(props: Partial<React.ComponentProps<typeof BarionSection>> = {}) {
  const all = {
    barion: base,
    canManage: true,
    busy: false,
    onSave: jest.fn(async () => null as "posKey" | "payee" | null),
    onToggle: jest.fn(),
    onDisconnect: jest.fn(),
    ...props,
  };
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<BarionSection {...all} />);
  });
  const find = (id: string) => tree.root.findAll((n) => n.props?.testID === id && typeof n.type !== "string");
  return { ...all, find, has: (id: string) => find(id).length > 0 };
}

describe("BarionSection", () => {
  it("saves the POSKey and payee, then clears the POSKey field", async () => {
    const r = render();
    act(() => r.find("barion-poskey")[0].props.onChangeText("0123456789abcdef"));
    act(() => r.find("barion-payee")[0].props.onChangeText("shop@example.hu"));
    await act(async () => {
      r.find("barion-save")[0].props.onPress();
    });
    expect(r.onSave).toHaveBeenCalledWith("0123456789abcdef", "shop@example.hu");
    expect(r.find("barion-poskey")[0].props.value).toBe("");
    expect(r.find("barion-poskey")[0].props.secureTextEntry).toBe(true);
  });

  it("shows the connected payee with switch and disconnect", () => {
    const r = render({ barion: { configured: true, connected: true, enabled: true, payee: "shop@example.hu", active: true } });
    expect(r.has("barion-poskey")).toBe(false);
    act(() => r.find("barion-enabled")[0].props.onValueChange(false));
    expect(r.onToggle).toHaveBeenCalledWith(false);
    act(() => r.find("barion-disconnect")[0].props.onPress());
    expect(r.onDisconnect).toHaveBeenCalled();
  });

  it("is read-only for non-managers and says when Barion is unavailable", () => {
    expect(render({ canManage: false }).has("barion-save")).toBe(false);
    expect(render({ barion: { ...base, configured: false } }).has("barion-not-configured")).toBe(true);
  });
});
