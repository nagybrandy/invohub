// components/invoices/composer/ReceiptItems.test.tsx
// Simple (total-only) mode asks for the amount's VAT rate when the caller
// passes one, so a VAT-registered company's simple receipt can be filed in
// the NAV daily report under its rate.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { ReceiptItems } from "@/components/invoices/composer/ReceiptItems";

jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ foreground: "#000", muted: "#666", primary: "#4f46e5" }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/segmented-control", () => ({ SegmentedControl: () => null }));
jest.mock("@/components/layout/FormField", () => ({
  FormField: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
jest.mock("@/components/invoices/composer/ComposerSection", () => ({
  ComposerSection: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
jest.mock("@/components/invoices/composer/ComposerTotals", () => ({ ComposerTotals: () => null }));
jest.mock("@/components/ui/input", () => {
  const { TextInput, View } = require("react-native");
  return {
    Input: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    InputField: (props: Record<string, unknown>) => <TextInput {...props} />,
  };
});

type SelectProps = { value: string; options: { value: string }[]; onChange: (v: string) => void; testID?: string };
const selects: Record<string, SelectProps> = {};
jest.mock("@/components/invoices/composer/ItemSelect", () => ({
  ItemSelect: (props: SelectProps) => {
    selects[props.testID ?? ""] = props;
    return null;
  },
}));

const t = (key: string) => key;
const base = {
  entryMode: "simple" as const,
  onEntryModeChange: jest.fn(),
  currency: "HUF" as never,
  totalAmount: "5000",
  onTotalAmountChange: jest.fn(),
  items: [],
  onUpdate: jest.fn(),
  onAdd: jest.fn(),
  onRemove: jest.fn(),
  totals: { netTotal: 0, vatBreakdown: [], grossTotal: 0 },
  t,
};

beforeEach(() => {
  for (const key of Object.keys(selects)) delete selects[key];
});

describe("ReceiptItems simple mode VAT rate", () => {
  it("shows a VAT select with the Hungarian rates and reports changes", () => {
    const onSimpleVatRateChange = jest.fn();
    act(() => {
      TestRenderer.create(
        <ReceiptItems {...base} simpleVatRate={27} onSimpleVatRateChange={onSimpleVatRateChange} />
      );
    });
    const select = selects["receipt-simple-vat"];
    expect(select).toBeDefined();
    expect(select.value).toBe("27");
    expect(select.options.map((o) => o.value)).toEqual(["27", "18", "5", "0"]);
    act(() => select.onChange("5"));
    expect(onSimpleVatRateChange).toHaveBeenCalledWith(5);
  });

  it("shows no VAT select when the caller passes no rate (AAM company)", () => {
    act(() => {
      TestRenderer.create(<ReceiptItems {...base} />);
    });
    expect(selects["receipt-simple-vat"]).toBeUndefined();
  });
});
