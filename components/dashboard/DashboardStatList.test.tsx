// Phones: the two stat cards merge into one card of two rows (spec B5).
import TestRenderer, { act } from "react-test-renderer";
import { DashboardStatList } from "@/components/dashboard/DashboardStatList";

jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ foreground: "#000", muted: "#666" }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children, testID }: { children: React.ReactNode; testID?: string }) => {
    const { View } = require("react-native");
    return <View testID={testID}>{children}</View>;
  },
}));
for (const m of ["box", "card", "hstack", "pressable", "text", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

const rows = [
  { testID: "dashboard-stat-received", label: "Beérkezett", amount: "810 425 Ft", sub: "2026. december · 3 db" },
  {
    testID: "dashboard-stat-vat",
    label: "Becsült ÁFA",
    amount: "120 000 Ft",
    sub: "2026. IV. negyedév",
    info: "Tájékoztató",
    infoLabel: "Az ÁFA időszakáról",
  },
];

function render(props: Partial<React.ComponentProps<typeof DashboardStatList>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<DashboardStatList rows={rows} {...props} />);
  });
  return tree;
}
const hosts = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => n.props.testID === id && typeof n.type === "string");

describe("DashboardStatList", () => {
  it("is one card with two rows that keep the stat testIDs, amounts and sub-lines", () => {
    const tree = render();
    expect(hosts(tree, "dashboard-stat-list")).toHaveLength(1);
    const list = hosts(tree, "dashboard-stat-list")[0];
    expect(list.findAll((n) => n.props.testID === "dashboard-stat-received").length).toBeGreaterThan(0);
    expect(list.findAll((n) => n.props.testID === "dashboard-stat-vat").length).toBeGreaterThan(0);
    const json = JSON.stringify(tree.toJSON());
    for (const text of ["810", "425", "120", "000", "Beérkezett", "Becsült ÁFA", "2026. IV. negyedév"]) expect(json).toContain(text);
    expect(String(hosts(tree, "dashboard-stat-vat")[0].props.className)).toContain("border-t");
    expect(String(hosts(tree, "dashboard-stat-received")[0].props.className)).toContain("min-h-11");
  });

  it("keeps the info button with its label and tooltip", () => {
    const tree = render();
    const info = hosts(tree, "dashboard-stat-vat-info")[0];
    expect(info.props.accessibilityLabel).toBe("Az ÁFA időszakáról");
    expect(hosts(tree, "dashboard-stat-vat-tooltip")).toHaveLength(1);
    expect(hosts(tree, "dashboard-stat-received-info")).toHaveLength(0);
    // 44px hit area on web (hitSlop is ignored by react-native-web), with the 18px circle inside
    expect(String(info.props.className)).toContain("h-11");
    expect(String(info.props.className)).toContain("w-11");
  });

  it("shows two skeleton rows while loading", () => {
    const tree = render({ loading: true });
    expect(hosts(tree, "dashboard-stat-received-skeleton")).toHaveLength(1);
    expect(hosts(tree, "dashboard-stat-vat-skeleton")).toHaveLength(1);
    expect(JSON.stringify(tree.toJSON())).not.toContain("810");
  });
});
