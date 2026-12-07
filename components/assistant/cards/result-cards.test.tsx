import TestRenderer, { act } from "react-test-renderer";
import { InvoiceListCard } from "@/components/assistant/cards/InvoiceListCard";
import { UnpaidSummaryCard } from "@/components/assistant/cards/UnpaidSummaryCard";
import type { InvoiceListCardData, UnpaidSummaryCardData } from "@/lib/assistant/cards";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#1", muted: "#2", destructive: "#3", ok: "#4", warn: "#5" }),
}));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));

function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  return r;
}
// Host nodes only: a composite and its host both carry the testID.
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => n.props.testID === id && typeof n.type === "string");
const pressables = (r: TestRenderer.ReactTestRenderer, id: string) =>
  // Outermost element per testID (wrappers forward the same props down).
  r.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === "function" && n.parent?.props.testID !== id);
const texts = (r: TestRenderer.ReactTestRenderer) =>
  r.root
    .findAll((n) => typeof n.props.children === "string")
    .map((n) => n.props.children as string)
    .join("|");

const list: InvoiceListCardData = {
  type: "invoiceList",
  total: 12,
  rows: [
    { id: "i1", number: "2026-1", documentType: "invoice", clientName: "Alfa Kft.", dueDate: "2026-11-09", gross: 127000, currency: "HUF", status: "unpaid" },
    { id: "d1", number: null, documentType: "invoice", clientName: "Béta Bt.", dueDate: "2026-12-15", gross: 5000, currency: "EUR", status: "draft" },
  ],
};

describe("InvoiceListCard", () => {
  it("shows a row per invoice with partner, number, status and the total", () => {
    const r = render(<InvoiceListCard card={list} onOpenInvoice={jest.fn()} onOpenList={jest.fn()} />);
    expect(byId(r, "assistant-invoice-row")).toHaveLength(2);
    expect(byId(r, "invoice-status-chip").length).toBeGreaterThanOrEqual(2);
    const t = texts(r);
    expect(t).toContain("Alfa Kft.");
    expect(t).toContain("2026-1");
    expect(t).toContain('assistant.results.list.shown:{"shown":2,"total":12}');
  });

  it("a row opens the invoice (a draft opens in the editor); the footer opens the list", () => {
    const onOpenInvoice = jest.fn();
    const onOpenList = jest.fn();
    const r = render(<InvoiceListCard card={list} onOpenInvoice={onOpenInvoice} onOpenList={onOpenList} />);
    act(() => pressables(r, "assistant-invoice-row")[0].props.onPress());
    act(() => pressables(r, "assistant-invoice-row")[1].props.onPress());
    expect(onOpenInvoice.mock.calls).toEqual([
      ["i1", false],
      ["d1", true],
    ]);
    act(() => pressables(r, "assistant-invoice-list-all")[0].props.onPress());
    expect(onOpenList).toHaveBeenCalled();
  });

  it("rows are buttons with an accessible label", () => {
    const r = render(<InvoiceListCard card={list} onOpenInvoice={jest.fn()} onOpenList={jest.fn()} />);
    const row = pressables(r, "assistant-invoice-row")[0];
    expect(row.props.accessibilityRole).toBe("button");
    expect(row.props.accessibilityLabel).toContain("Alfa Kft.");
    // Status and due date are read out too (the label replaces the row's content for screen readers).
    expect(row.props.accessibilityLabel).toContain("status");
    expect(row.props.accessibilityLabel).toContain("assistant.results.list.due");
  });
});

describe("UnpaidSummaryCard", () => {
  const card: UnpaidSummaryCardData = { type: "unpaidSummary", outstanding: 320000, overdue: 120000, overdueCount: 2, oldestOverdueDays: 14, currency: "HUF" };

  it("shows outstanding, overdue, the overdue count and the oldest overdue days; nothing is pressable", () => {
    const r = render(<UnpaidSummaryCard card={card} />);
    expect(byId(r, "assistant-unpaid-card")).toHaveLength(1);
    const t = texts(r);
    expect(t).toMatch(/320\D?000/);
    expect(t).toMatch(/120\D?000/);
    expect(t).toContain('assistant.results.unpaid.overdueCount:{"count":2}');
    expect(t).toContain('assistant.results.unpaid.oldest:{"count":14}');
    expect(r.root.findAll((n) => typeof n.props.onPress === "function")).toHaveLength(0);
  });

  it("with nothing overdue it says so instead of zero rows", () => {
    const r = render(<UnpaidSummaryCard card={{ ...card, overdue: 0, overdueCount: 0, oldestOverdueDays: 0 }} />);
    expect(texts(r)).toContain("assistant.results.unpaid.noneOverdue");
  });
});
