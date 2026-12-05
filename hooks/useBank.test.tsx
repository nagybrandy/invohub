import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useBankActions, useBankSummary, useBankTransaction, useBankTransactions } from "@/hooks/useBank";
import { apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({ apiFetch: jest.fn() }));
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

beforeEach(() => jest.clearAllMocks());

describe("useBankSummary", () => {
  it("loads the needs-review count", async () => {
    mockApiFetch.mockResolvedValue({ needsReview: 7, latestImportAt: null });
    const ref = await renderHook(() => useBankSummary());
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/summary");
    expect(ref.current.needsReview).toBe(7);
    expect(ref.current.loading).toBe(false);
  });

  it("falls back to 0 on error (a dashboard card must never break the page)", async () => {
    mockApiFetch.mockRejectedValue(new Error("boom"));
    const ref = await renderHook(() => useBankSummary());
    expect(ref.current.needsReview).toBe(0);
    expect(ref.current.error).toBe(true);
  });
});

describe("useBankTransactions", () => {
  it("passes the status filter and exposes rows + counts", async () => {
    mockApiFetch.mockResolvedValue({ transactions: [{ id: "t1" }], nextCursor: null, counts: { needs_review: 1 } });
    const ref = await renderHook(() => useBankTransactions("needs_review"));
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/transactions?status=needs_review&limit=50");
    expect(ref.current.transactions).toHaveLength(1);
    expect(ref.current.counts.needs_review).toBe(1);
  });

  it("omits status for the All filter and reports errors", async () => {
    mockApiFetch.mockRejectedValue(new Error("x"));
    const ref = await renderHook(() => useBankTransactions(undefined));
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/transactions?limit=50");
    expect(ref.current.error).toBe(true);
    expect(ref.current.transactions).toEqual([]);
  });
});

describe("useBankTransaction", () => {
  it("loads one transaction with candidates", async () => {
    mockApiFetch.mockResolvedValue({ transaction: { id: "t1" }, candidates: [], whyReview: [], events: [] });
    const ref = await renderHook(() => useBankTransaction("t1"));
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/transactions/t1");
    expect(ref.current.detail?.transaction.id).toBe("t1");
  });

  it("ignores a slower response for an id that is no longer current", async () => {
    let resolveOld!: (v: unknown) => void;
    mockApiFetch.mockImplementation(((path: string) =>
      path.endsWith("/old")
        ? new Promise((r) => (resolveOld = r))
        : Promise.resolve({ transaction: { id: "new" }, candidates: [], whyReview: [], events: [] })) as never);
    const ref: { current: ReturnType<typeof useBankTransaction> | null } = { current: null };
    function Host({ id }: { id: string }) {
      ref.current = useBankTransaction(id);
      return null;
    }
    let r!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(<Host id="old" />);
    });
    await act(async () => {
      r.update(<Host id="new" />);
      await Promise.resolve();
    });
    await act(async () => {
      resolveOld({ transaction: { id: "old" }, candidates: [], whyReview: [], events: [] });
      await Promise.resolve();
    });
    expect(ref.current?.detail?.transaction.id).toBe("new");
  });

  it("does not fetch without an id", async () => {
    const ref = await renderHook(() => useBankTransaction(undefined));
    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(ref.current.detail).toBeNull();
  });
});

describe("useBankActions", () => {
  it("confirm posts allocations to the confirm endpoint", async () => {
    mockApiFetch.mockResolvedValue({ transaction: { id: "t1" } });
    const ref = await renderHook(() => useBankActions());
    await act(async () => {
      await ref.current.confirm("t1", [{ invoiceId: "i1", amount: "100.00" }]);
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/transactions/t1/confirm", {
      method: "POST",
      body: JSON.stringify({ allocations: [{ invoiceId: "i1", amount: "100.00" }] }),
    });
  });

  it("reject, ignore (with reason), restore and undo hit their endpoints", async () => {
    mockApiFetch.mockResolvedValue({});
    const ref = await renderHook(() => useBankActions());
    await act(async () => {
      await ref.current.reject("t1", "i1");
      await ref.current.ignore("t1", "private");
      await ref.current.restore("t1");
      await ref.current.undo("m1");
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/transactions/t1/reject", {
      method: "POST",
      body: JSON.stringify({ invoiceId: "i1" }),
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/transactions/t1/ignore", {
      method: "POST",
      body: JSON.stringify({ reason: "private" }),
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/transactions/t1/restore", { method: "POST", body: "{}" });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/bank/matches/m1/undo", { method: "POST", body: "{}" });
  });

  it("upload sends multipart form data with the file", async () => {
    mockApiFetch.mockResolvedValue({ importId: "x" });
    const ref = await renderHook(() => useBankActions());
    const file = new File(["a,b"], "k.csv", { type: "text/csv" });
    await act(async () => {
      await ref.current.upload(file);
    });
    const [path, init] = mockApiFetch.mock.calls[0];
    expect(path).toBe("/api/bank/imports");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).body).toBeInstanceOf(FormData);
    expect(((init as RequestInit).body as FormData).get("file")).toBeTruthy();
  });

  it("tracks the pending flag and rethrows failures", async () => {
    let resolve!: (v: unknown) => void;
    mockApiFetch.mockImplementation(() => new Promise((r) => (resolve = r)) as never);
    const ref = await renderHook(() => useBankActions());
    let p!: Promise<unknown>;
    await act(async () => {
      p = ref.current.undo("m1");
    });
    expect(ref.current.pending).toBe(true);
    await act(async () => {
      resolve({});
      await p;
    });
    expect(ref.current.pending).toBe(false);

    mockApiFetch.mockRejectedValue(new Error("409"));
    await act(async () => {
      await expect(ref.current.undo("m1")).rejects.toThrow("409");
    });
    expect(ref.current.pending).toBe(false);
  });
});
