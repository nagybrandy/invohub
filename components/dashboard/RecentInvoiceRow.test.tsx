// Phone recent-invoice row (B6): two lines, 64px, no kebab menu.
import TestRenderer, { act } from "react-test-renderer";
import { RecentInvoiceRow } from "@/components/dashboard/RecentInvoiceRow";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("@/components/invoices/InvoiceStatusChip", () => ({
  InvoiceStatusChip: ({ status }: { status: string }) => {
    const { Text } = require("react-native");
    return <Text testID="chip">{status}</Text>;
  },
}));
for (const m of ["box", "hstack", "pressable", "text"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

function render(invoice = makeInvoice(), onPress = jest.fn()) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<RecentInvoiceRow invoice={invoice} now={new Date("2026-09-14T12:00:00Z")} onPress={onPress} />);
  });
  return { tree, onPress };
}
const hosts = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => n.props.testID === id && typeof n.type === "string");

describe("RecentInvoiceRow", () => {
  it("is a 64px two-line button with partner, amount, number · date and the status chip", () => {
    const invoice = makeInvoice({ clientName: "Minta Kft.", invoiceNumber: "KA-2026-00017", status: "sent" });
    const { tree, onPress } = render(invoice);
    const row = hosts(tree, "dashboard-recent-row")[0];
    expect(row.props.accessibilityRole).toBe("button");
    expect(String(row.props.className)).toContain("min-h-16");
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("Minta Kft.");
    expect(json).toContain("KA-2026-00017");
    expect(json).toContain("Ft");
    expect(hosts(tree, "chip")).toHaveLength(1);
    act(() => {
      let node: TestRenderer.ReactTestInstance | null = row;
      while (node && typeof node.props.onPress !== "function") node = node.parent;
      node!.props.onPress();
    });
    expect(onPress).toHaveBeenCalledWith(invoice);
  });

  it("a draft shows Piszkozat instead of a number, keeps the date, and has no menu", () => {
    const { tree } = render(makeInvoice({ invoiceNumber: "", status: "draft", issueDate: "2026-09-10" }));
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("invoices.status.draft · ");
    expect(json).toMatch(/2026\. ?09\. ?10/);
    expect(hosts(tree, "overflow-menu-trigger")).toHaveLength(0);
  });

  it("an overdue invoice shows the overdue chip", () => {
    const { tree } = render(makeInvoice({ status: "sent", dueDate: "2026-08-01" }));
    expect(hosts(tree, "chip")[0].children.join("")).toBe("overdue");
  });

  it("the accessible label names partner, amount and status", () => {
    const { tree } = render(makeInvoice({ clientName: "Minta Kft.", status: "paid" }));
    const label = String(hosts(tree, "dashboard-recent-row")[0].props.accessibilityLabel);
    expect(label).toContain("Minta Kft.");
    expect(label).toContain("Ft");
    expect(label).toContain("invoices.status.paid");
  });
});
