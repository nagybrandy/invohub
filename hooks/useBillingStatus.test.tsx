import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useBillingStatus } from "@/hooks/useBillingStatus";
import { apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({ apiFetch: jest.fn() }));
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const status = (state: string) => ({ state, plan: "free" });

async function renderHook() {
  const ref: { current: ReturnType<typeof useBillingStatus> | null } = { current: null };
  function Host() {
    ref.current = useBillingStatus();
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
    await Promise.resolve();
  });
  return ref;
}

describe("useBillingStatus", () => {
  afterEach(() => jest.useRealTimers());

  it("loads the status on mount", async () => {
    mockApiFetch.mockResolvedValue(status("free"));
    const ref = await renderHook();
    expect(mockApiFetch).toHaveBeenCalledWith("/api/billing/status", expect.anything());
    expect(ref.current?.loading).toBe(false);
    expect(ref.current?.status).toMatchObject({ state: "free" });
    expect(ref.current?.error).toBeNull();
  });

  it("exposes an error and keeps status null when the request fails", async () => {
    mockApiFetch.mockRejectedValue(new Error("boom"));
    const ref = await renderHook();
    expect(ref.current?.error).toBe("boom");
    expect(ref.current?.status).toBeNull();
  });

  it("refetch reloads", async () => {
    mockApiFetch.mockResolvedValue(status("free"));
    const ref = await renderHook();
    mockApiFetch.mockResolvedValue(status("active"));
    await act(async () => {
      await ref.current!.refetch();
    });
    expect(ref.current?.status).toMatchObject({ state: "active" });
  });

  it("poll refetches until the predicate holds", async () => {
    jest.useFakeTimers();
    mockApiFetch.mockResolvedValue(status("free"));
    const ref = await renderHook();
    mockApiFetch.mockResolvedValueOnce(status("free")).mockResolvedValue(status("active"));
    let result: unknown;
    await act(async () => {
      const p = ref.current!.poll({ until: (s) => s.state === "active", everyMs: 2000, maxMs: 30000 });
      await jest.advanceTimersByTimeAsync(2000);
      await jest.advanceTimersByTimeAsync(2000);
      result = await p;
    });
    expect(result).toBe(true);
    expect(ref.current?.status).toMatchObject({ state: "active" });
  });

  it("poll gives up after maxMs", async () => {
    jest.useFakeTimers();
    mockApiFetch.mockResolvedValue(status("free"));
    const ref = await renderHook();
    let result: unknown;
    await act(async () => {
      const p = ref.current!.poll({ until: (s) => s.state === "active", everyMs: 2000, maxMs: 6000 });
      await jest.advanceTimersByTimeAsync(10000);
      result = await p;
    });
    expect(result).toBe(false);
  });
});
