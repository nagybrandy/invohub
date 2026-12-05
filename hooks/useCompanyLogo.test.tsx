// hooks/useCompanyLogo.test.tsx
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useCompanyLogo } from "@/hooks/useCompanyLogo";
import { ApiError, apiFetch } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: jest.fn(),
}));

const mockApiFetch = apiFetch as jest.Mock;
const LOGO = { dataUri: "data:image/png;base64,AAAA", mime: "image/png", size: 3 };

async function renderHook() {
  const ref: { current: ReturnType<typeof useCompanyLogo> | null } = { current: null };
  function Host() {
    ref.current = useCompanyLogo();
    return null;
  }
  await act(async () => {
    TestRenderer.create(<Host />);
    await Promise.resolve();
  });
  return ref;
}

describe("useCompanyLogo", () => {
  beforeEach(() => mockApiFetch.mockReset());

  it("loads the stored logo", async () => {
    mockApiFetch.mockResolvedValueOnce({ logo: LOGO });
    const ref = await renderHook();
    expect(mockApiFetch).toHaveBeenCalledWith("/api/company/logo");
    expect(ref.current!.logo).toEqual(LOGO);
    expect(ref.current!.loading).toBe(false);
  });

  it("upload POSTs base64 and stores the result", async () => {
    mockApiFetch.mockResolvedValueOnce({ logo: null }).mockResolvedValueOnce({ logo: LOGO });
    const ref = await renderHook();
    await act(async () => {
      await ref.current!.upload("AAAA");
    });
    expect(mockApiFetch).toHaveBeenLastCalledWith("/api/company/logo", { method: "POST", body: JSON.stringify({ base64: "AAAA" }) });
    expect(ref.current!.logo).toEqual(LOGO);
    expect(ref.current!.error).toBeNull();
  });

  it("surfaces the server error code and keeps the old logo", async () => {
    mockApiFetch.mockResolvedValueOnce({ logo: LOGO }).mockRejectedValueOnce(new ApiError("big", 413, "tooLarge"));
    const ref = await renderHook();
    await act(async () => {
      await ref.current!.upload("AAAA");
    });
    expect(ref.current!.error).toBe("tooLarge");
    expect(ref.current!.logo).toEqual(LOGO);
  });

  it("remove DELETEs and clears the logo", async () => {
    mockApiFetch.mockResolvedValueOnce({ logo: LOGO }).mockResolvedValueOnce({ logo: null });
    const ref = await renderHook();
    await act(async () => {
      await ref.current!.remove();
    });
    expect(mockApiFetch).toHaveBeenLastCalledWith("/api/company/logo", { method: "DELETE" });
    expect(ref.current!.logo).toBeNull();
  });
});
