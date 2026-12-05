import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useWebshopReview } from "@/hooks/useWebshopReview";
import { apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({ apiFetch: jest.fn() }));
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

async function renderHook(reason?: string) {
  const ref: { current: ReturnType<typeof useWebshopReview> | null } = { current: null };
  function Host() {
    ref.current = useWebshopReview(reason);
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
    await Promise.resolve();
  });
  return ref;
}

describe("useWebshopReview", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApiFetch.mockResolvedValue({ items: [{ id: "l1" }], counts: { thirdCountry: 1 }, total: 1, canAct: true });
  });

  it("loads the review list with counts", async () => {
    const ref = await renderHook();
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/review");
    expect(ref.current?.items).toHaveLength(1);
    expect(ref.current?.counts).toEqual({ thirdCountry: 1 });
    expect(ref.current?.canAct).toBe(true);
  });

  it("passes the reason filter", async () => {
    await renderHook("thirdCountry");
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/review?reason=thirdCountry");
  });

  it("issues a draft and refreshes", async () => {
    const ref = await renderHook();
    mockApiFetch
      .mockResolvedValueOnce({ invoiceId: "inv1" })
      .mockResolvedValueOnce({ items: [], counts: {}, total: 0 });
    let result: unknown;
    await act(async () => {
      result = await ref.current?.issue("l1");
    });
    expect(result).toEqual({ invoiceId: "inv1" });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/review/l1/issue", { method: "POST" });
    expect(ref.current?.items).toHaveLength(0);
  });

  it("discards a draft and refreshes", async () => {
    const ref = await renderHook();
    mockApiFetch.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ items: [], counts: {}, total: 0 });
    await act(async () => {
      await ref.current?.discard("l1");
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/review/l1/discard", { method: "POST" });
  });

  it("surfaces a load error", async () => {
    mockApiFetch.mockRejectedValue(new Error("down"));
    const ref = await renderHook();
    expect(ref.current?.error).toBe("down");
  });
});
