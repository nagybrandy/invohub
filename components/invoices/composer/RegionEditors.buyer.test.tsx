// The composer PDF view edits the buyer region with the SAME StepPartner as the
// form view, so it gets the grouped unified partner picker (and its resolve
// flow) without a second implementation.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { RegionEditorBody } from "@/components/invoices/composer/RegionEditors";
import type { InvoiceComposerState } from "@/components/invoices/composer/useInvoiceComposer";

const mockStepPartner = jest.fn((_props: unknown) => null);
jest.mock("@/components/invoices/composer/StepPartner", () => ({
  StepPartner: (props: unknown) => mockStepPartner(props),
}));
jest.mock("@/components/invoices/composer/StepDatesPayment", () => ({ StepDatesPayment: () => null }));
jest.mock("@/components/invoices/composer/LineItemRow", () => ({ LineItemRow: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});

it("the buyer region mounts StepPartner with the composer state and, in create mode, the recent invoices", () => {
  const composer = { t: (k: string) => k, mode: "create", recentInvoices: [{ id: "i1" }] } as unknown as InvoiceComposerState;
  act(() => {
    TestRenderer.create(<RegionEditorBody id="buyer" composer={composer} />);
  });
  expect(mockStepPartner).toHaveBeenCalledWith(expect.objectContaining({ mode: "create", copyInvoices: [{ id: "i1" }] }));
});
