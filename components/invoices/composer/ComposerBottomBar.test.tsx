// The composer's bottom bar: one 68px row on wide windows, two rows on phones.
import * as React from "react";
import { useWindowDimensions } from "react-native";
import { Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { ComposerBottomBar } from "@/components/invoices/composer/ComposerBottomBar";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${opts.amount}` : key),
  }),
}));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: jest.fn() }));

const mockWidth = useWindowDimensions as jest.Mock;

function render(width: number, props: Partial<React.ComponentProps<typeof ComposerBottomBar>> = {}) {
  mockWidth.mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 });
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ComposerBottomBar net={1000} gross={1270} currency="HUF" netLabel="Nettó" grossLabel="Bruttó" {...props}>
        <Text testID="action">Kiállítás</Text>
      </ComposerBottomBar>,
    );
  });
  const find = (id: string) => tree.root.findAll((n) => n.props?.testID === id && typeof n.type === "string");
  return { tree, find, json: () => JSON.stringify(tree.toJSON()) };
}

describe("ComposerBottomBar", () => {
  it("wide: the summary, totals and actions share one row", () => {
    const { find, json } = render(1440, { summary: <Text>chip</Text> });
    expect(find("composer-bottom-bar")).toHaveLength(1);
    expect(find("composer-bottom-row")).toHaveLength(1);
    expect(find("composer-bottom-row")[0].findAll((n) => n.props?.testID === "composer-bottom-summary" && typeof n.type === "string")).toHaveLength(1);
    expect(find("composer-bottom-row")[0].findAll((n) => n.props?.testID === "composer-bottom-totals" && typeof n.type === "string")).toHaveLength(1);
    expect(find("composer-bottom-row")[0].findAll((n) => n.props?.testID === "action" && typeof n.type === "string")).toHaveLength(1);
    expect(json()).not.toContain("invoices.totals.netInline");
  });

  it("an error replaces the summary and keeps role=alert", () => {
    const { find } = render(1440, { summary: <Text>chip</Text>, error: "Hiba" });
    expect(find("composer-bottom-summary")).toHaveLength(0);
    expect(find("composer-bottom-error")[0].props.accessibilityRole).toBe("alert");
  });

  it("phone: net is inline beside the gross, the actions sit on their own row", () => {
    const { find, json } = render(375, { summary: <Text>chip</Text> });
    expect(json()).toContain("invoices.totals.netInline");
    expect(json()).toContain("invoices.totals.grossShort");
    expect(find("composer-bottom-gross")).toHaveLength(1);
    expect(find("composer-bottom-actions")).toHaveLength(1);
    expect(find("composer-bottom-row")[0].findAll((n) => n.props?.testID === "action" && typeof n.type === "string")).toHaveLength(0);
  });

  it("phone: with no net amount there is no net text", () => {
    const { json } = render(375, { net: undefined });
    expect(json()).not.toContain("invoices.totals.netInline");
  });
});
