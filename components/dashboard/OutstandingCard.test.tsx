// components/dashboard/OutstandingCard.test.tsx
// The Kintlévőség hero card wears the 2026-12 brand surface (navy with
// ribbons) and keeps its filtered-list shortcuts.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { OutstandingCard } from "@/components/dashboard/OutstandingCard";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/card", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/marketing/BrandRibbons", () => {
  const { View } = require("react-native");
  return { BrandRibbons: (props: { testID?: string }) => <View testID={props.testID} /> };
});

async function render(overrides: Partial<React.ComponentProps<typeof OutstandingCard>> = {}) {
  const handlers = { onOpenAll: jest.fn(), onOpenNotDue: jest.fn(), onOpenOverdue: jest.fn() };
  let tree!: TestRenderer.ReactTestRenderer;
  await act(() => {
    tree = TestRenderer.create(
      <OutstandingCard
        outstanding={300000}
        overdueTotal={100000}
        outstandingCount={3}
        overdueCount={1}
        asOf="2026. 12. 03."
        {...handlers}
        {...overrides}
      />,
    );
  });
  return { tree, handlers };
}

describe("OutstandingCard", () => {
  it("sits on the navy brand surface with the ribbon backdrop", async () => {
    const { tree } = await render();
    const card = tree.root.findByProps({ testID: "dashboard-outstanding" });
    expect(card.props.className).toContain("bg-navy");
    expect(tree.root.findByProps({ testID: "dashboard-outstanding-ribbons" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "dashboard-outstanding-amount" }).props.className).toContain(
      "text-white",
    );
  });

  it("opens the matching filtered lists from the bar and the hero number", async () => {
    const { tree, handlers } = await render();
    await act(() => tree.root.findByProps({ testID: "dashboard-outstanding-segment-not-due" }).props.onPress());
    await act(() => tree.root.findByProps({ testID: "dashboard-outstanding-segment-overdue" }).props.onPress());
    await act(() => tree.root.findByProps({ testID: "dashboard-outstanding-open-all" }).props.onPress());
    expect(handlers.onOpenNotDue).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenOverdue).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenAll).toHaveBeenCalledTimes(1);
  });

  it("shows the skeleton while loading", async () => {
    const { tree } = await render({ loading: true });
    expect(tree.root.findByProps({ testID: "dashboard-outstanding-skeleton" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "dashboard-outstanding-amount" })).toHaveLength(0);
  });

  it("with nothing outstanding there is no empty bar and no legend, just the zero state", async () => {
    const { tree } = await render({ outstanding: 0, overdueTotal: 0, outstandingCount: 0, overdueCount: 0 });
    const ids = (id: string) => tree.root.findAll((n) => n.props?.testID === id);
    expect(ids("dashboard-outstanding-bar-empty")).toHaveLength(0);
    expect(ids("dashboard-outstanding-legend-not-due")).toHaveLength(0);
    expect(ids("dashboard-outstanding-legend-overdue")).toHaveLength(0);
    expect(ids("dashboard-outstanding-count").length).toBeGreaterThan(0);
  });

  it("with an outstanding balance the bar and legend stay", async () => {
    const { tree } = await render();
    const ids = (id: string) => tree.root.findAll((n) => n.props?.testID === id);
    expect(ids("dashboard-outstanding-bar").length).toBeGreaterThan(0);
    expect(ids("dashboard-outstanding-legend-not-due").length).toBeGreaterThan(0);
  });

  it("the hero number is a 44px target on phones", async () => {
    const { tree } = await render();
    const open = tree.root.findAll((n) => n.props?.testID === "dashboard-outstanding-open-all")[0];
    expect(String(open.props.className)).toContain("phone:min-h-11");
  });
});
