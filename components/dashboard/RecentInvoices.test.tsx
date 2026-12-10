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
jest.mock("@/components/invoices/InvoiceCard", () => {
  const { View } = require("react-native");
  return { InvoiceCard: ({ invoice }: { invoice: Invoice }) => <View testID={`card-${invoice.id}`} /> };
});
jest.mock("@/components/invoices/InvoiceListTable", () => {
  const { View } = require("react-native");
  return { InvoiceListTable: (props: { hideRowMenu?: boolean; layout?: string }) => <View testID="recent-table" {...{ hideRowMenu: props.hideRowMenu, layout: props.layout }} /> };
});
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#1", muted: "#2" }) }));

const noop = () => undefined;

function render(props: Partial<React.ComponentProps<typeof RecentInvoices>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <RecentInvoices invoices={[]} onOpenInvoice={noop} onOpenAll={noop} onDelete={noop} {...props} />,
    );
  });
  return tree;
}

const hosts = (tree: TestRenderer.ReactTestRenderer, testID: string) =>
  tree.root.findAll((n) => n.props.testID === testID && typeof n.type === "string");

describe("RecentInvoices", () => {
  it("with no invoices shows a real empty state with a button to the first invoice", () => {
    const onNewInvoice = jest.fn();
    const tree = render({ onNewInvoice });
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("home.recent.emptyTitle");
    expect(json).toContain("home.recent.emptyBody");
    const cta = tree.root.findAll((n) => n.props.testID === "dashboard-recent-empty-cta" && typeof n.props.onPress === "function")[0];
    act(() => cta.props.onPress());
    expect(onNewInvoice).toHaveBeenCalled();
  });

  it("a failed load says so with a retry, not 'no invoices yet'", () => {
    const onRetry = jest.fn();
    const tree = render({ error: true, onRetry, onNewInvoice: jest.fn() });
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("home.recent.loadError");
    expect(json).not.toContain("home.recent.emptyTitle");
    const retry = tree.root.findAll((n) => n.props.testID === "dashboard-recent-retry" && typeof n.props.onPress === "function")[0];
    act(() => retry.props.onPress());
    expect(onRetry).toHaveBeenCalled();
  });

  it("shows a skeleton, not the empty text, while loading", () => {
    const tree = render({ loading: true });
    expect(hosts(tree, "dashboard-recent-loading")).toHaveLength(1);
    expect(JSON.stringify(tree.toJSON())).not.toContain("home.recent.emptyTitle");
  });

  it("renders a card per invoice on a narrow container", () => {
    const tree = render({ invoices: [{ id: "a" } as Invoice, { id: "b" } as Invoice] });
    expect(hosts(tree, "card-a")).toHaveLength(1);
    expect(hosts(tree, "card-b")).toHaveLength(1);
  });

  function layoutAt(tree: TestRenderer.ReactTestRenderer, width: number) {
    const box = tree.root.find((n) => typeof n.props.onLayout === "function" && typeof n.type === "string");
    act(() => box.props.onLayout({ nativeEvent: { layout: { width, height: 400, x: 0, y: 0 } } }));
  }

  it("keeps cards when the box is over 820 px but too narrow for every column (Partner overlapped Kelt)", () => {
    const tree = render({ invoices: [{ id: "a" } as Invoice] });
    layoutAt(tree, 840);
    expect(hosts(tree, "card-a")).toHaveLength(1);
    expect(hosts(tree, "recent-table")).toHaveLength(0);
  });

  it("shows the table, without an empty row-menu column, once every column fits", () => {
    const tree = render({ invoices: [{ id: "a" } as Invoice] });
    layoutAt(tree, 1000);
    const table = hosts(tree, "recent-table");
    expect(table).toHaveLength(1);
    expect(table[0].props.hideRowMenu).toBe(true);
    expect(table[0].props.layout).toBe("table");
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
