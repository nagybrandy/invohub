import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useOnlinePayment } from "@/hooks/useOnlinePayment";
import { apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({ apiFetch: jest.fn() }));
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;
const redirect = jest.fn();
const status = { configured: true, connected: true, chargesEnabled: true, detailsSubmitted: true, enabled: true, active: true };

async function renderHook() {
  const ref: { current: ReturnType<typeof useOnlinePayment> | null } = { current: null };
  function Host() {
    ref.current = useOnlinePayment({ redirect });
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
  });
  return ref;
}

beforeEach(() => jest.clearAllMocks());

describe("useOnlinePayment", () => {
  it("loads the status and canManage", async () => {
    mockApiFetch.mockResolvedValueOnce({ status, canManage: true });
    const ref = await renderHook();
    expect(mockApiFetch).toHaveBeenCalledWith("/api/payments/online", { cache: "no-store" });
    expect(ref.current!.status).toEqual(status);
    expect(ref.current!.canManage).toBe(true);
    expect(ref.current!.loading).toBe(false);
  });

  it("connect posts and redirects to Stripe onboarding", async () => {
    mockApiFetch.mockResolvedValueOnce({ status, canManage: true }).mockResolvedValueOnce({ url: "https://connect.stripe.test/x" });
    const ref = await renderHook();
    await act(async () => {
      await ref.current!.connect();
    });
    expect(mockApiFetch).toHaveBeenLastCalledWith("/api/payments/online", { method: "POST", body: "{}" });
    expect(redirect).toHaveBeenCalledWith("https://connect.stripe.test/x");
  });

  it("setEnabled patches and reloads; errors surface", async () => {
    mockApiFetch
      .mockResolvedValueOnce({ status, canManage: true })
      .mockResolvedValueOnce({ enabled: false })
      .mockResolvedValueOnce({ status: { ...status, enabled: false, active: false }, canManage: true });
    const ref = await renderHook();
    await act(async () => {
      await ref.current!.setEnabled(false);
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/payments/online", { method: "PATCH", body: JSON.stringify({ enabled: false }) });
    expect(ref.current!.status?.active).toBe(false);

    mockApiFetch.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await ref.current!.connect();
    });
    expect(ref.current!.error).toBe(true);
    expect(redirect).not.toHaveBeenCalled();
  });
});
