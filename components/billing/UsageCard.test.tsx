import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import type { BillingStatus } from "@/lib/billing/view";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
for (const m of ["box", "pressable", "text"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { UsageCard } from "@/components/billing/UsageCard";

const status = (over: Partial<BillingStatus> = {}, limit: number | null = 15) =>
  ({ enforcement: true, usage: { documents: { used: 8, limit } }, ...over }) as BillingStatus;
const render = (s: BillingStatus | null | undefined, onOpen = jest.fn()) => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<UsageCard status={s} onOpen={onOpen} />);
  });
  return { tree, onOpen, has: (id: string) => tree.root.findAll((n) => n.props?.testID === id).length > 0 };
};

describe("UsageCard (dashboard E4)", () => {
  it("renders a meter and a link to the subscription page", () => {
    const { has, tree, onOpen } = render(status());
    expect(has("dashboard-usage-card")).toBe(true);
    expect(tree.root.findAll((n) => n.props?.accessibilityRole === "progressbar")).not.toHaveLength(0);
    act(() => tree.root.findAll((n) => n.props?.testID === "dashboard-usage-card-open")[0].props.onPress());
    expect(onOpen).toHaveBeenCalled();
  });
  it("is hidden while enforcement is off, for unlimited plans and before the status loads", () => {
    expect(render(status({ enforcement: false })).has("dashboard-usage-card")).toBe(false);
    expect(render(status({}, null)).has("dashboard-usage-card")).toBe(false);
    expect(render(null).has("dashboard-usage-card")).toBe(false);
    expect(render(undefined).has("dashboard-usage-card")).toBe(false);
  });
});
