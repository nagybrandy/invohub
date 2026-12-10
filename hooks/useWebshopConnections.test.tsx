import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useWebshopConnections } from "@/hooks/useWebshopConnections";
import { apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({ apiFetch: jest.fn() }));
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

async function renderHook() {
  const ref: { current: ReturnType<typeof useWebshopConnections> | null } = { current: null };
  function Host() {
    ref.current = useWebshopConnections();
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
    await Promise.resolve();
  });
  return ref;
}

describe("useWebshopConnections", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApiFetch.mockResolvedValue({ connections: [{ id: "c1", name: "Minta" }], canManage: true });
  });

  it("loads connections and the manage flag on mount", async () => {
    const ref = await renderHook();
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/connections");
    expect(ref.current?.connections).toHaveLength(1);
    expect(ref.current?.canManage).toBe(true);
    expect(ref.current?.loading).toBe(false);
  });

  it("exposes whether Shopify can be connected (off unless the server says so)", async () => {
    expect((await renderHook()).current?.shopifyConnect).toBe(false);
    mockApiFetch.mockResolvedValue({ connections: [], canManage: true, shopifyConnect: true });
    expect((await renderHook()).current?.shopifyConnect).toBe(true);
  });

  it("defaults to read-only when the server does not grant management", async () => {
    mockApiFetch.mockResolvedValue({ connections: [], canManage: false });
    const ref = await renderHook();
    expect(ref.current?.canManage).toBe(false);
  });

  it("creates a connection, returns the one-time secret and refreshes", async () => {
    const ref = await renderHook();
    mockApiFetch
      .mockResolvedValueOnce({ connectionId: "c2", publicKey: "ih_pk_a", secretKey: "ih_sk_b" })
      .mockResolvedValueOnce({ connections: [], canManage: true });
    let created: unknown;
    await act(async () => {
      created = await ref.current?.create({ platform: "woocommerce", name: "Minta", shopUrl: "https://minta.hu" });
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/connections", {
      method: "POST",
      body: JSON.stringify({ platform: "woocommerce", name: "Minta", shopUrl: "https://minta.hu" }),
    });
    expect(created).toEqual({ connectionId: "c2", publicKey: "ih_pk_a", secretKey: "ih_sk_b" });
  });

  it("does not keep the secret in hook state", async () => {
    const ref = await renderHook();
    mockApiFetch
      .mockResolvedValueOnce({ connectionId: "c2", publicKey: "ih_pk_a", secretKey: "ih_sk_b" })
      .mockResolvedValueOnce({ connections: [], canManage: true });
    await act(async () => {
      await ref.current?.create({ platform: "woocommerce", name: "M", shopUrl: "https://m.hu" });
    });
    expect(JSON.stringify(ref.current)).not.toContain("ih_sk_b");
  });

  it("rotates a key", async () => {
    const ref = await renderHook();
    mockApiFetch
      .mockResolvedValueOnce({ publicKey: "ih_pk_n", secretKey: "ih_sk_n" })
      .mockResolvedValueOnce({ connections: [], canManage: true });
    await act(async () => {
      await ref.current?.rotate("c1");
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/connections/c1/rotate-key", { method: "POST" });
  });

  it("disconnects and refreshes", async () => {
    const ref = await renderHook();
    mockApiFetch.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ connections: [], canManage: true });
    await act(async () => {
      await ref.current?.disconnect("c1");
    });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/webshop/connections/c1", { method: "DELETE" });
    expect(ref.current?.connections).toHaveLength(0);
  });

  it("surfaces a load error", async () => {
    mockApiFetch.mockRejectedValue(new Error("nope"));
    const ref = await renderHook();
    expect(ref.current?.error).toBe("nope");
  });
});
