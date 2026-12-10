// components/receipts/ReceiptStatusChip.test.tsx
import TestRenderer, { act } from "react-test-renderer";
import { Text } from "react-native";
import { ReceiptStatusChip } from "@/components/receipts/ReceiptStatusChip";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));

function render(receipt: { stornoOfReceiptId?: string | null; cancelledAt?: string | null }) {
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<ReceiptStatusChip receipt={receipt} />);
  });
  return tree!;
}

describe("ReceiptStatusChip", () => {
  it("shows 'cancelled' (Sztornózva) for a cancelled original", () => {
    const tree = render({ cancelledAt: "2026-12-03T10:00:00.000Z" });
    expect(tree.root.findByType(Text).props.children).toBe("receipts.status.cancelled");
  });

  it("shows 'cancellation receipt' for a sztornó receipt", () => {
    const tree = render({ stornoOfReceiptId: "r1" });
    expect(tree.root.findByType(Text).props.children).toBe("receipts.status.storno");
  });

  it("renders nothing for a plain receipt", () => {
    expect(render({}).toJSON()).toBeNull();
  });
});
