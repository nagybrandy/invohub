import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useIncomingInvoices } from "@/hooks/useIncomingInvoices";
import { apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({ apiFetch: jest.fn() }));
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

async function renderHook() {
  const ref: { current: ReturnType<typeof useIncomingInvoices> | null } = { current: null };
  function Host() {
    ref.current = useIncomingInvoices();
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
    await Promise.resolve();
  });
  return ref;
}

describe("useIncomingInvoices", () => {
  beforeEach(() => jest.clearAllMocks());

  it("loads the stored incoming invoices", async () => {
    mockApiFetch.mockResolvedValue({ invoices: [{ id: "i1" }] });
    const ref = await renderHook();
    expect(mockApiFetch).toHaveBeenCalledWith("/api/nav/incoming");
    expect(ref.current?.invoices).toEqual([{ id: "i1" }]);
    expect(ref.current?.loading).toBe(false);
  });

  it("syncs from NAV with POST and replaces the list", async () => {
    mockApiFetch.mockResolvedValueOnce({ invoices: [] }).mockResolvedValueOnce({ synced: 1, scanned: 3, invoices: [{ id: "i2" }] });
    const ref = await renderHook();
    let result: unknown;
    await act(async () => {
      result = await ref.current!.sync();
    });
    expect(mockApiFetch).toHaveBeenLastCalledWith("/api/nav/incoming", { method: "POST", body: JSON.stringify({}) });
    expect(result).toEqual({ synced: 1, scanned: 3 });
    expect(ref.current?.invoices).toEqual([{ id: "i2" }]);
  });

  it("surfaces the load error", async () => {
    mockApiFetch.mockRejectedValue(new Error("boom"));
    const ref = await renderHook();
    expect(ref.current?.error).toBe(true);
  });
});
