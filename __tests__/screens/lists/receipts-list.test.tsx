// /receipts list: the cancellation status (Sztornózva / Sztornó nyugta) is
// visible in both the table column and the narrow card.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
const mockT = (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key);
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});

const mockReceipts = [
  { id: "r1", receiptNumber: "NYG-001", clientName: null, totalAmount: 1270, currency: "HUF", navSubmitted: false, stornoOfReceiptId: null, cancelledAt: "2026-12-03T10:00:00.000Z", issuedAt: "2026-12-03T09:00:00.000Z" },
  { id: "r2", receiptNumber: "NYG-002", clientName: null, totalAmount: -1270, currency: "HUF", navSubmitted: false, stornoOfReceiptId: "r1", cancelledAt: null, issuedAt: "2026-12-03T10:00:00.000Z" },
  { id: "r3", receiptNumber: "NYG-003", clientName: null, totalAmount: 500, currency: "HUF", navSubmitted: false, stornoOfReceiptId: null, cancelledAt: null, issuedAt: "2026-12-03T11:00:00.000Z" },
];
jest.mock("@/hooks/useReceipts", () => ({
  useReceipts: () => ({ receipts: mockReceipts, loading: false, error: null, refresh: jest.fn() }),
}));

const mockUi = require("@/__tests__/mocks/gluestack-ui");
jest.mock("@/components/ui/box", () => mockUi);
jest.mock("@/components/ui/text", () => mockUi);
jest.mock("@/components/ui/vstack", () => mockUi);
jest.mock("@/components/ui/button", () => ({ Button: mockUi.Pressable, ButtonText: mockUi.Text }));
jest.mock("@/components/invoices/NavStateIcon", () => ({ NavStateIcon: () => null }));
jest.mock("@/components/lists/ListCardRow", () => ({
  ListCardRow: ({ badges }: { badges?: React.ReactNode }) => <>{badges}</>,
}));
jest.mock("@/components/lists/ListFooterBar", () => ({ ListFooterBar: () => null }));
jest.mock("@/components/lists/ListSearchField", () => ({ ListSearchField: () => null }));
jest.mock("@/components/layout/OverflowMenu", () => ({ OverflowMenu: () => null }));
jest.mock("@/components/layout/PageHeader", () => ({ PageHeader: () => null }));
jest.mock("@/components/layout/ScreenLayout", () => ({
  ScreenLayout: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
jest.mock("@/components/layout/StateView", () => ({ StateView: () => null }));
// Render every column cell and every card for each row.
jest.mock("@/components/lists/ListTable", () => ({
  ListTable: ({ columns, rows, renderCard }: any) => {
    const { Fragment } = require("react");
    return (
    <>
      {rows.map((r: any) => (
        <Fragment key={r.id}>
          {columns.map((c: any) => (
            <Fragment key={c.key}>{c.render(r)}</Fragment>
          ))}
          {renderCard(r)}
        </Fragment>
      ))}
    </>
    );
  },
}));
jest.mock("@/components/ui/badge", () => mockUi);

describe("receipts list — cancellation status", () => {
  it("shows Sztornózva on the cancelled original and Sztornó nyugta on the cancelling receipt", () => {
    const Screen = require("@/app/(app)/receipts/index").default;
    let tree: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<Screen />);
    });
    const json = JSON.stringify(tree!.toJSON());
    // Once in the table column and once in the card, per affected row.
    expect(json.match(/receipts\.status\.cancelled/g)).toHaveLength(2);
    expect(json.match(/receipts\.status\.storno/g)).toHaveLength(2);
  });
});
