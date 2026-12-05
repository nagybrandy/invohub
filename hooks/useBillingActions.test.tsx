import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useBillingActions } from "@/hooks/useBillingActions";
import { apiFetch, ApiError } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({
  apiFetch: jest.fn(),
  ApiError: jest.requireActual("@/lib/api/client").ApiError,
}));
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;
const assign = jest.fn();

async function renderHook(onAlreadySubscribed = jest.fn()) {
  const ref: { current: ReturnType<typeof useBillingActions> | null } = { current: null };
  function Host() {
    ref.current = useBillingActions({ redirect: assign, onAlreadySubscribed });
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
  });
  return { ref, onAlreadySubscribed };
}

beforeEach(() => jest.clearAllMocks());

describe("useBillingActions", () => {
  it("startCheckout posts plan and interval and redirects to the url", async () => {
    mockApiFetch.mockResolvedValue({ url: "https://checkout.stripe.test/1" });
    const { ref } = await renderHook();
    await act(async () => {
      await ref.current!.startCheckout("pro", "monthly");
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "monthly" }) });
    expect(assign).toHaveBeenCalledWith("https://checkout.stripe.test/1");
  });

  it("openPortal posts and redirects", async () => {
    mockApiFetch.mockResolvedValue({ url: "https://portal.stripe.test/1" });
    const { ref } = await renderHook();
    await act(async () => {
      await ref.current!.openPortal();
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/billing/portal", { method: "POST", body: "{}" });
    expect(assign).toHaveBeenCalledWith("https://portal.stripe.test/1");
  });

  it("409 alreadySubscribed opens the portal instead and tells the caller", async () => {
    mockApiFetch
      .mockRejectedValueOnce(new ApiError("already", 409, "alreadySubscribed"))
      .mockResolvedValueOnce({ url: "https://portal.stripe.test/2" });
    const { ref, onAlreadySubscribed } = await renderHook();
    await act(async () => {
      await ref.current!.startCheckout("pro", "monthly");
    });
    expect(onAlreadySubscribed).toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith("https://portal.stripe.test/2");
    expect(ref.current?.error).toBe(false);
  });

  it("sets an error (and does not redirect) when the request fails or has no url", async () => {
    mockApiFetch.mockRejectedValueOnce(new Error("x"));
    const { ref } = await renderHook();
    await act(async () => {
      await ref.current!.openPortal();
    });
    expect(ref.current?.error).toBe(true);
    expect(ref.current?.pending).toBeNull();
    mockApiFetch.mockResolvedValueOnce({});
    await act(async () => {
      await ref.current!.openPortal();
    });
    expect(ref.current?.error).toBe(true);
    expect(assign).not.toHaveBeenCalled();
  });

  it("reports which action is pending while in flight", async () => {
    let resolve!: (v: unknown) => void;
    mockApiFetch.mockReturnValue(new Promise((r) => (resolve = r)) as never);
    const { ref } = await renderHook();
    let p!: Promise<void>;
    act(() => {
      p = ref.current!.startCheckout("alap", "yearly");
    });
    expect(ref.current?.pending).toBe("checkout:alap:yearly");
    await act(async () => {
      resolve({ url: "u" });
      await p;
    });
  });
});
