// The phone has no tab bar on /invoices/<id>/edit, so a failed load must not be a dead end.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import EditInvoiceScreen from "@/app/(app)/invoices/[id]/edit";

const mockApiFetch = jest.fn();
const mockPush = jest.fn();
jest.mock("@/lib/api/client", () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));
jest.mock("@/lib/routing/route-param", () => ({ useRouteParam: (k: string) => (k === "id" ? "inv-1" : null) }));
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("@/components/invoices/composer/InvoiceComposer", () => ({ InvoiceComposer: () => null }));

it("shows an error with a back link when the invoice fails to load", async () => {
  mockApiFetch.mockRejectedValueOnce(new Error("boom"));
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<EditInvoiceScreen />);
  });
  const find = (id: string) => tree.root.findAll((n) => n.props?.testID === id);
  expect(find("invoice-edit-load-error").length).toBeGreaterThan(0);
  expect(JSON.stringify(tree.toJSON())).toContain("invoices.detail.loadFailed");
  const back = tree.root.findAll((n) => n.props?.testID === "invoice-edit-back" && typeof n.props.onPress === "function")[0];
  act(() => back.props.onPress());
  expect(mockPush).toHaveBeenCalledWith("/invoices");
});
