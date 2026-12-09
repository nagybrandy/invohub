import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useRecurringInvoices } from "@/hooks/useRecurringInvoices";
import { apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({
  apiFetch: jest.fn(),
  ApiError: jest.requireActual("@/lib/api/client").ApiError,
}));
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

async function renderHook<T>(hook: () => T) {
  const ref: { current: T | null } = { current: null };
  function Host() {
    ref.current = hook();
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
    await Promise.resolve();
    await Promise.resolve();
  });
  return ref as { current: T };
}

const tpl = (over: Record<string, unknown> = {}) => ({ id: "t1", status: "active", missedPeriods: [], ...over });

beforeEach(() => {
  jest.clearAllMocks();
  mockApiFetch.mockResolvedValue({ templates: [tpl()] });
});

describe("useRecurringInvoices", () => {
  it("loads the list", async () => {
    const ref = await renderHook(() => useRecurringInvoices());
    expect(mockApiFetch).toHaveBeenCalledWith("/api/invoices/recurring");
    expect(ref.current.templates).toHaveLength(1);
    expect(ref.current.loading).toBe(false);
    expect(ref.current.error).toBe(false);
  });

  it("reports an error and an empty list when the load fails", async () => {
    mockApiFetch.mockRejectedValue(new Error("boom"));
    const ref = await renderHook(() => useRecurringInvoices());
    expect(ref.current.error).toBe(true);
    expect(ref.current.templates).toEqual([]);
  });

  it("create POSTs the body and refreshes", async () => {
    const ref = await renderHook(() => useRecurringInvoices());
    mockApiFetch.mockResolvedValueOnce({ template: tpl({ id: "new" }) }).mockResolvedValue({ templates: [tpl(), tpl({ id: "new" })] });
    let created: unknown;
    await act(async () => {
      created = await ref.current.create({ sourceInvoiceId: "inv1", frequency: "monthly", startDate: "2027-01-31" });
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/invoices/recurring", {
      method: "POST",
      body: JSON.stringify({ sourceInvoiceId: "inv1", frequency: "monthly", startDate: "2027-01-31" }),
    });
    expect(created).toMatchObject({ id: "new" });
    expect(ref.current.templates).toHaveLength(2);
  });

  it("update / pause / resume PATCH the right body", async () => {
    const ref = await renderHook(() => useRecurringInvoices());
    mockApiFetch.mockResolvedValue({ template: tpl(), templates: [tpl()] });
    await act(async () => {
      await ref.current.update("t1", { frequency: "yearly" });
      await ref.current.pause("t1");
      await ref.current.resume("t1");
    });
    const patches = mockApiFetch.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(patches.map((c) => [c[0], (c[1] as RequestInit).body])).toEqual([
      ["/api/invoices/recurring/t1", JSON.stringify({ frequency: "yearly" })],
      ["/api/invoices/recurring/t1", JSON.stringify({ status: "paused" })],
      ["/api/invoices/recurring/t1", JSON.stringify({ status: "active" })],
    ]);
  });

  it("remove DELETEs and refreshes", async () => {
    const ref = await renderHook(() => useRecurringInvoices());
    mockApiFetch.mockResolvedValue({ ok: true, templates: [] });
    await act(async () => {
      await ref.current.remove("t1");
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/invoices/recurring/t1", { method: "DELETE" });
  });

  it("createMissed / dismissMissed POST periodDates and the action, returning the resolution and refreshing", async () => {
    const ref = await renderHook(() => useRecurringInvoices());
    const resolution = { created: [{ periodDate: "2027-01-15", invoiceId: "d1" }], dismissed: [], alreadyHandled: [], template: tpl() };
    mockApiFetch.mockResolvedValueOnce(resolution).mockResolvedValue({ templates: [tpl()] });
    let out: unknown;
    await act(async () => {
      out = await ref.current.createMissed("t1", ["2027-01-15"]);
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/invoices/recurring/t1/missed", {
      method: "POST",
      body: JSON.stringify({ periodDates: ["2027-01-15"], action: "create" }),
    });
    expect(out).toEqual(resolution);

    mockApiFetch.mockResolvedValueOnce({ ...resolution, created: [], dismissed: ["2027-01-15"] }).mockResolvedValue({ templates: [tpl()] });
    await act(async () => {
      await ref.current.dismissMissed("t1", ["2027-01-15"]);
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/invoices/recurring/t1/missed", {
      method: "POST",
      body: JSON.stringify({ periodDates: ["2027-01-15"], action: "dismiss" }),
    });
  });

  it("a failed mutation rejects with the ApiError (so the sheet can show its code) and does not refresh", async () => {
    const ref = await renderHook(() => useRecurringInvoices());
    const { ApiError } = jest.requireActual("@/lib/api/client");
    mockApiFetch.mockClear();
    mockApiFetch.mockRejectedValueOnce(new ApiError("startInPast", 422, "startInPast"));
    await expect(ref.current.create({ sourceInvoiceId: "x", frequency: "monthly" })).rejects.toMatchObject({ code: "startInPast" });
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
  });
});
