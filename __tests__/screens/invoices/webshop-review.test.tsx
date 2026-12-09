// __tests__/screens/invoices/webshop-review.test.tsx
// Invoices > Webshopból érkezett, ellenőrizendő.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
    i18n: { language: "hu" },
  }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));

const mockIssue = jest.fn();
const mockDiscard = jest.fn();
const mockRefresh = jest.fn();
let mockState: Record<string, unknown>;
let mockReasonArg: string | undefined;
jest.mock("@/hooks/useWebshopReview", () => ({
  useWebshopReview: (reason?: string) => {
    mockReasonArg = reason;
    return mockState;
  },
}));

import WebshopReviewScreen from "@/app/(app)/invoices/webshop";

const item = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  invoiceId: "inv1",
  connectionId: "c1",
  shopName: "Minta Bolt",
  orderNumber: "#1241",
  buyerName: "Kiss Anna",
  orderTotal: "23900",
  currency: "HUF",
  paid: true,
  reasons: [{ code: "euConsumerOss", blocking: false }],
  blocking: false,
  createdAt: "2026-12-05T10:00:00Z",
  ...over,
});

function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<WebshopReviewScreen />);
  });
  const all = (id: string) => tree.root.findAll((n) => n.props?.testID === id);
  return { tree, all, has: (id: string) => all(id).length > 0 };
}
async function press(node: TestRenderer.ReactTestInstance) {
  await act(async () => {
    node.props.onPress?.();
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockState = {
    items: [item()],
    counts: { euConsumerOss: 1 },
    canAct: true,
    loading: false,
    error: null,
    refresh: mockRefresh,
    issue: mockIssue,
    discard: mockDiscard,
  };
});

describe("WebshopReviewScreen", () => {
  it("renders an empty state, not a list, when nothing waits for review", () => {
    mockState.items = [];
    mockState.counts = {};
    const { has } = render();
    expect(has("webshop-review-list")).toBe(false);
    expect(JSON.stringify(render().tree.toJSON())).toContain("webshop.review.emptyTitle");
  });

  it("shows a separate storno-needed section whose button opens the invoice (never auto-storno)", () => {
    mockState.refunds = [{ id: "l9", invoiceId: "inv9", shopName: "Minta Bolt", orderNumber: "#1228", invoiceNumber: "INV-2026-0139" }];
    const { has, all } = render();
    expect(has("webshop-refund-section")).toBe(true);
    expect(has("webshop-refund-l9")).toBe(true);
    act(() => all("webshop-refund-open-l9")[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith("/invoices/inv9");
  });

  it("hides the storno section when nothing was refunded", () => {
    mockState.refunds = [];
    expect(render().has("webshop-refund-section")).toBe(false);
  });

  it("shows the order with its reason chip and a filter chip with a count", () => {
    const { has } = render();
    expect(has("webshop-review-l1")).toBe(true);
    expect(has("reason-chip-euConsumerOss")).toBe(true);
    expect(has("webshop-filter-euConsumerOss")).toBe(true);
  });

  it("keeps Kiállítás disabled while a reason blocks it", () => {
    mockState.items = [item({ reasons: [{ code: "missingAddress", blocking: true }], blocking: true })];
    const { all, has } = render();
    expect(all("webshop-issue-l1")[0].props.isDisabled).toBe(true);
    expect(has("webshop-blocked-l1")).toBe(true);
  });

  it("Kiállítás opens the confirmation first and only then issues", async () => {
    mockIssue.mockResolvedValue(undefined);
    const { all, tree } = render();
    await press(all("webshop-issue-l1")[0]);
    expect(mockIssue).not.toHaveBeenCalled();
    // The confirmation restates the non-blocking reason.
    expect(JSON.stringify(tree.toJSON())).toContain("webshop.reason.euConsumerOss.chip");
    await press(all("webshop-issue-dialog-confirm")[0]);
    expect(mockIssue).toHaveBeenCalledWith("l1");
  });

  it("shows a non-blocking notice when the invoice was issued but marking it paid failed", async () => {
    mockIssue.mockResolvedValue({ invoiceId: "inv1", paidMarkFailed: true });
    const { all, has } = render();
    await press(all("webshop-issue-l1")[0]);
    await press(all("webshop-issue-dialog-confirm")[0]);
    expect(has("webshop-review-notice")).toBe(true);
    expect(has("webshop-review-error")).toBe(false);
  });

  it("shows an error when issuing is rejected", async () => {
    mockIssue.mockRejectedValue(new Error("x"));
    const { all, has } = render();
    await press(all("webshop-issue-l1")[0]);
    await press(all("webshop-issue-dialog-confirm")[0]);
    expect(has("webshop-review-error")).toBe(true);
  });

  it("Szerkesztés opens the existing draft editor", async () => {
    const { all } = render();
    await press(all("webshop-edit-l1")[0]);
    expect(mockPush).toHaveBeenCalledWith("/invoices/inv1/edit");
  });

  it("Elvetés confirms before discarding", async () => {
    mockDiscard.mockResolvedValue(undefined);
    const { all } = render();
    await press(all("webshop-discard-l1")[0]);
    expect(mockDiscard).not.toHaveBeenCalled();
    await press(all("webshop-discard-dialog-confirm")[0]);
    expect(mockDiscard).toHaveBeenCalledWith("l1");
  });

  it("hides the actions for a read-only role", () => {
    mockState.canAct = false;
    const { has } = render();
    expect(has("webshop-review-l1")).toBe(true);
    expect(has("webshop-issue-l1")).toBe(false);
    expect(has("webshop-discard-l1")).toBe(false);
  });

  it("filters by reason code", async () => {
    const { all, tree } = render();
    await press(all("webshop-filter-euConsumerOss")[0]);
    expect(mockReasonArg).toBe("euConsumerOss");
    expect(tree).toBeTruthy();
  });

  it("truncates long shop and buyer names to one line", () => {
    mockState.items = [item({ shopName: "x".repeat(200), buyerName: "y".repeat(200) })];
    const { all } = render();
    expect(all("webshop-review-l1")[0].findAll((n) => n.props?.numberOfLines === 1).length).toBeGreaterThanOrEqual(2);
  });
});
