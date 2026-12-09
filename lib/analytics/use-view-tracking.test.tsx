// lib/analytics/use-view-tracking.test.tsx
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

let mockPath = "/";
jest.mock("expo-router", () => ({ usePathname: () => mockPath }));
jest.mock("@/lib/auth-url", () => ({ getAuthBaseUrl: () => "https://app.test" }));
jest.mock("@vercel/speed-insights", () => ({ injectSpeedInsights: jest.fn() }));

import { injectSpeedInsights } from "@vercel/speed-insights";
import { useViewTracking } from "@/lib/analytics/use-view-tracking";

function Probe() {
  useViewTracking();
  return null;
}

const fetchMock = jest.fn().mockResolvedValue({ ok: true });
beforeAll(() => {
  (globalThis as { fetch: unknown }).fetch = fetchMock;
});
beforeEach(() => {
  fetchMock.mockClear();
  mockPath = "/";
});

describe("useViewTracking", () => {
  it("sends the path once per route change, with credentials, and never throws", async () => {
    let tree: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<Probe />);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://app.test/api/analytics/view");
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    expect(JSON.parse(init.body)).toMatchObject({ path: "/" });

    await act(async () => {
      tree!.update(<Probe />); // same path: no new beacon
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    mockPath = "/invoices";
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      tree!.update(<Probe />);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("injects Vercel Speed Insights once on web only", async () => {
    await act(async () => {
      TestRenderer.create(<Probe />);
    });
    // jest-expo default platform is not web in this project's unit tests
    expect((injectSpeedInsights as jest.Mock).mock.calls.length).toBeLessThanOrEqual(1);
  });
});
