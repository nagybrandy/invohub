// __tests__/screens/receipt-detail.test.tsx
// Receipt detail: "Sztornó" action behind a confirm dialog, the
// "Sztornózva" badge and the link between original and cancelling receipt.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() },
}));
// `t` must be referentially stable: the screen's reload() depends on it.
const mockT = (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key);
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock("@/lib/routing/route-param", () => ({ useRouteParam: () => "r1" }));

const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: (...a: unknown[]) => mockApiFetch(...a),
}));

const mockConfirm = jest.fn();
jest.mock("@/lib/ui/confirm", () => ({ confirmAsync: (...a: unknown[]) => mockConfirm(...a) }));

jest.mock("react-native-qrcode-svg", () => () => null);
jest.mock("@/components/layout/PageHeader", () => ({ PageHeader: ({ meta }: { meta?: React.ReactNode }) => <>{meta ?? null}</> }));
jest.mock("@/components/layout/ScreenLayout", () => ({
  ScreenLayout: ({ header, children }: { header?: React.ReactNode; children?: React.ReactNode }) => (
    <>
      {header ?? null}
      {children}
    </>
  ),
}));
jest.mock("@/components/receipts/ReceiptNavCard", () => ({ ReceiptNavCard: () => null }));

const mockUi = require("@/__tests__/mocks/gluestack-ui");
jest.mock("@/components/ui/box", () => mockUi);
jest.mock("@/components/ui/vstack", () => mockUi);
jest.mock("@/components/ui/hstack", () => mockUi);
jest.mock("@/components/ui/card", () => mockUi);
jest.mock("@/components/ui/text", () => mockUi);
jest.mock("@/components/ui/heading", () => mockUi);
jest.mock("@/components/ui/pressable", () => mockUi);
jest.mock("@/components/ui/button", () => ({ Button: mockUi.Pressable, ButtonText: mockUi.Text }));

const base = {
  id: "r1",
  userId: "u1",
  receiptNumber: "NYG-2026-001",
  totalAmount: 1270,
  currency: "HUF",
  paymentMethod: "cash",
  qrToken: "t",
  qrUrl: "http://x/receipts/view?token=t",
  navSubmitted: false,
  lineItems: [],
  stornoOfReceiptId: null,
  cancelledAt: null,
  cancelledByReceiptId: null,
  issuedAt: "2026-12-03T10:00:00.000Z",
  createdAt: "2026-12-03T10:00:00.000Z",
  updatedAt: "2026-12-03T10:00:00.000Z",
};

async function renderScreen() {
  const Screen = require("@/app/(app)/receipts/[id]/index").default;
  let tree: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<Screen />);
    await Promise.resolve();
    await Promise.resolve();
  });
  return tree!;
}

function pressableWithText(root: TestRenderer.ReactTestInstance, text: string) {
  return root
    .findAll((n) => typeof n.props?.onPress === "function")
    .find((n) => n.findAll((c) => c.props?.children === text).length > 0);
}

describe("ReceiptDetailScreen — sztornó", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("offers the Sztornó action on an issued receipt and posts only after confirmation", async () => {
    mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") return { receipt: { ...base, id: "r2", receiptNumber: "NYG-2026-002" } };
      return { receipt: base, linkedReceipt: null, navMode: "demo" };
    });
    const tree = await renderScreen();
    const action = pressableWithText(tree.root, "receipts.storno.action");
    expect(action).toBeTruthy();

    // Declined: nothing is posted.
    mockConfirm.mockResolvedValueOnce(false);
    await act(async () => {
      await action!.props.onPress();
    });
    expect(mockApiFetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: "receipts.storno.title", destructive: true })
    );

    // Confirmed: POST /storno, then navigate to the new receipt.
    mockConfirm.mockResolvedValueOnce(true);
    await act(async () => {
      await action!.props.onPress();
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/receipts/r1/storno", { method: "POST" });
    expect(mockPush).toHaveBeenCalledWith("/receipts/r2");
  });

  it("shows the 'Sztornózva' badge and a link to the sztornó, and hides the action", async () => {
    mockApiFetch.mockResolvedValue({
      receipt: { ...base, cancelledAt: "2026-12-03T11:00:00.000Z", cancelledByReceiptId: "r2" },
      linkedReceipt: { id: "r2", receiptNumber: "NYG-2026-002", relation: "cancelledBy" },
      navMode: "demo",
    });
    const tree = await renderScreen();
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("receipts.status.cancelled");
    expect(pressableWithText(tree.root, "receipts.storno.action")).toBeUndefined();

    const link = pressableWithText(tree.root, 'receipts.storno.cancelledBy:{"number":"NYG-2026-002"}');
    expect(link).toBeTruthy();
    await act(async () => {
      link!.props.onPress();
    });
    expect(mockPush).toHaveBeenCalledWith("/receipts/r2");
  });

  it("on a sztornó receipt: shows the badge and a link to the original, and no action", async () => {
    mockApiFetch.mockResolvedValue({
      receipt: { ...base, id: "r2", receiptNumber: "NYG-2026-002", stornoOfReceiptId: "r1", totalAmount: -1270 },
      linkedReceipt: { id: "r1", receiptNumber: "NYG-2026-001", relation: "stornoOf" },
      navMode: "demo",
    });
    const tree = await renderScreen();
    expect(JSON.stringify(tree.toJSON())).toContain("receipts.status.storno");
    expect(pressableWithText(tree.root, "receipts.storno.action")).toBeUndefined();
    const link = pressableWithText(tree.root, 'receipts.storno.stornoOf:{"number":"NYG-2026-001"}');
    expect(link).toBeTruthy();
    await act(async () => {
      link!.props.onPress();
    });
    expect(mockPush).toHaveBeenCalledWith("/receipts/r1");
  });
});
