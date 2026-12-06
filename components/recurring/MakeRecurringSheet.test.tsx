import TestRenderer, { act } from "react-test-renderer";
import type { Invoice } from "@/lib/invoices/types";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
const mockSheet = jest.fn();
jest.mock("@/components/recurring/RecurringSheet", () => ({
  RecurringSheet: (props: any) => {
    mockSheet(props);
    return null;
  },
}));
const mockCreate = jest.fn();
jest.mock("@/hooks/useRecurringInvoices", () => ({ createRecurringTemplate: (...a: unknown[]) => mockCreate(...a) }));

import { MakeRecurringSheet } from "@/components/recurring/MakeRecurringSheet";

const invoice = { id: "inv1", clientName: "Acme", issueDate: "2026-11-30" } as Invoice;
const last = () => mockSheet.mock.calls[mockSheet.mock.calls.length - 1][0];

beforeEach(() => jest.clearAllMocks());

describe("MakeRecurringSheet", () => {
  it("is closed without an invoice", () => {
    act(() => {
      TestRenderer.create(<MakeRecurringSheet invoice={null} onClose={jest.fn()} />);
    });
    expect(last().open).toBe(false);
  });

  it("creates the schedule from the invoice, closes, and opens the recurring list", async () => {
    const onClose = jest.fn();
    mockCreate.mockResolvedValue({ id: "t1" });
    act(() => {
      TestRenderer.create(<MakeRecurringSheet invoice={invoice} onClose={onClose} />);
    });
    expect(last().open).toBe(true);
    expect(last().source).toEqual({ id: "inv1", clientName: "Acme", issueDate: "2026-11-30" });
    await act(async () => {
      await last().onSubmit({ frequency: "monthly", startDate: "2026-12-31", endDate: null, maxOccurrences: 6 });
    });
    expect(mockCreate).toHaveBeenCalledWith({
      sourceInvoiceId: "inv1",
      frequency: "monthly",
      startDate: "2026-12-31",
      endDate: null,
      maxOccurrences: 6,
    });
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/invoices/recurring");
  });

  it("a failed create rejects so the sheet shows the error, and does not navigate", async () => {
    mockCreate.mockRejectedValue(new Error("boom"));
    act(() => {
      TestRenderer.create(<MakeRecurringSheet invoice={invoice} onClose={jest.fn()} />);
    });
    await expect(last().onSubmit({ frequency: "monthly", startDate: "2026-12-31", endDate: null, maxOccurrences: null })).rejects.toThrow("boom");
    expect(mockPush).not.toHaveBeenCalled();
  });
});
