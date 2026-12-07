// components/dashboard/RecentInvoices.test.tsx
// "Legutóbbi számlák" (SPEC §7.1): the title and the "Összes" link sit outside
// the box that holds the list; the empty and loading states render.
import TestRenderer, { act } from "react-test-renderer";
import { RecentInvoices } from "@/components/dashboard/RecentInvoices";
import type { Invoice } from "@/lib/invoices/types";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/dashboard/RecentInvoiceRow", () => {
  const { View } = require("react-native");
  return { RecentInvoiceRow: ({ invoice }: { invoice: Invoice }) => <View testID={`card-${invoice.id}`} /> };
});
jest.mock("@/components/ui/card", () => require("@/__tests__/mocks/gluestack-ui"));
let lastTableProps: Record<string, unknown> | null = null;
jest.mock("@/components/invoices/InvoiceListTable", () => ({
  InvoiceListTable: (props: Record<string, unknown>) => {
    lastTableProps = props;
    const { View } = require("react-native");
    return <View testID="recent-table" />;
  },
}));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));

const noop = () => undefined;

function render(props: Partial<React.ComponentProps<typeof RecentInvoices>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <RecentInvoices invoices={[]} onOpenInvoice={noop} onOpenAll={noop} {...props} />,
    );
  });
  return tree;
}

const hosts = (tree: TestRenderer.ReactTestRenderer, testID: string) =>
  tree.root.findAll((n) => n.props.testID === testID && typeof n.type === "string");

function measure(tree: TestRenderer.ReactTestRenderer, width: number) {
  const box = tree.root.find((n) => typeof n.props.onLayout === "function" && typeof n.type === "string");
  act(() => {
    box.props.onLayout({ nativeEvent: { layout: { width, height: 300, x: 0, y: 0 } } });
  });
}

describe("RecentInvoices table threshold (dashboard only)", () => {
  it("is a table from 720px, forced, with the NAV column hidden while <= 820px", () => {
    const tree = render({ invoices: [{ id: "a" } as Invoice] });
    measure(tree, 720);
    expect(hosts(tree, "recent-table")).toHaveLength(1);
    expect(lastTableProps).toMatchObject({ layout: "table", hiddenColumns: ["nav"], compact: true, showMenu: false });
    measure(tree, 821);
    expect(lastTableProps).toMatchObject({ layout: "table" });
    expect(lastTableProps!.hiddenColumns).toBeUndefined();
    expect(lastTableProps!.compact).toBe(false);
  });

  it("the Összes link is a 44px target on phones", () => {
    const tree = render();
    expect(String(hosts(tree, "dashboard-recent-all")[0].props.className)).toContain("phone:min-h-11");
  });

  it("is cards below 720px", () => {
    const tree = render({ invoices: [{ id: "a" } as Invoice] });
    measure(tree, 719);
    expect(hosts(tree, "recent-table")).toHaveLength(0);
    expect(hosts(tree, "card-a")).toHaveLength(1);
  });
});

describe("RecentInvoices", () => {
  it("shows the empty text when there are no invoices", () => {
    const tree = render();
    expect(JSON.stringify(tree.toJSON())).toContain("dashboard.table.noInvoices");
  });

  it("shows a skeleton, not the empty text, while loading", () => {
    const tree = render({ loading: true });
    expect(hosts(tree, "dashboard-recent-loading")).toHaveLength(1);
    expect(JSON.stringify(tree.toJSON())).not.toContain("dashboard.table.noInvoices");
  });

  it("renders a two-line row per invoice on a narrow container (no kebab, no delete prop)", () => {
    const tree = render({ invoices: [{ id: "a" } as Invoice, { id: "b" } as Invoice] });
    expect(hosts(tree, "card-a")).toHaveLength(1);
    expect(hosts(tree, "card-b")).toHaveLength(1);
  });

  it("keeps the title and the Összes link outside the list box and opens the list", () => {
    const onOpenAll = jest.fn();
    const tree = render({ onOpenAll });
    const link = hosts(tree, "dashboard-recent-all")[0];
    // The list box is the node that gets the layout handler; the link is not inside it.
    const box = tree.root.find((n) => typeof n.props.onLayout === "function" && typeof n.type === "string");
    expect(box.findAll((n) => n.props.testID === "dashboard-recent-all")).toHaveLength(0);
    act(() => {
      let node: TestRenderer.ReactTestInstance | null = link;
      while (node && typeof node.props.onPress !== "function") node = node.parent;
      node!.props.onPress();
    });
    expect(onOpenAll).toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain("dashboard.recentInvoices");
  });
});
