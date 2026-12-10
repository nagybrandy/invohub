import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { resolvePartnerPick, usePartnerSearch } from "@/hooks/usePartnerSearch";

const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => {
  class ApiError extends Error {
    status: number;
    code?: string;
    body?: unknown;
    constructor(message: string, status: number, code?: string, body?: unknown) {
      super(message);
      this.status = status;
      this.code = code;
      this.body = body;
    }
  }
  return { ApiError, apiFetch: (...args: unknown[]) => mockApiFetch(...args) };
});
import { ApiError } from "@/lib/api/client";

type Hook = ReturnType<typeof usePartnerSearch>;

function mount(query: string, enabled = true) {
  const ref: { current: Hook | null } = { current: null };
  function Probe({ q, on }: { q: string; on: boolean }) {
    ref.current = usePartnerSearch(q, on);
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<Probe q={query} on={enabled} />);
  });
  return { ref, tree, rerender: (q: string, on = true) => act(() => tree.update(<Probe q={q} on={on} />)) };
}

const hit = (name: string) => ({ source: "directory", key: `directory:${name}`, name, taxNumber: "11111111-2-41", country: "HU" });
const response = (...names: string[]) => ({ groups: [{ source: "directory", hits: names.map(hit) }], minChars: 3 });

async function settle(ms = 400) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe("usePartnerSearch", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockApiFetch.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it("sends no request under 3 characters (or when disabled) and stays idle (test 38)", async () => {
    const a = mount("  du ");
    const b = mount("duna", false);
    await settle(1000);
    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(a.ref.current!.status).toBe("idle");
    expect(b.ref.current!.status).toBe("idle");
    expect(a.ref.current!.groups).toEqual([]);
  });

  it("debounces: waits for typing to settle, then searches once", async () => {
    mockApiFetch.mockResolvedValue(response("Duna Kft."));
    const { ref, rerender } = mount("dun");
    rerender("duna");
    rerender("duna k");
    expect(mockApiFetch).not.toHaveBeenCalled();
    await settle(200);
    expect(mockApiFetch).not.toHaveBeenCalled();
    await settle(200);
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    expect(mockApiFetch.mock.calls[0][0]).toBe("/api/partners/search?q=duna%20k");
    expect(ref.current!.status).toBe("ready");
    expect(ref.current!.groups[0].hits[0].name).toBe("Duna Kft.");
  });

  it("shows loading while the request is pending", async () => {
    mockApiFetch.mockReturnValue(new Promise(() => {}));
    const { ref } = mount("duna");
    expect(ref.current!.status).toBe("loading");
    await settle();
    expect(ref.current!.status).toBe("loading");
  });

  it("aborts the in-flight request on a new keystroke and ignores its stale answer (test 38)", async () => {
    let resolveFirst!: (v: unknown) => void;
    mockApiFetch
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce(response("Duna Zrt."));
    const { ref, rerender } = mount("duna");
    await settle();
    const firstSignal = (mockApiFetch.mock.calls[0][1] as { signal: AbortSignal }).signal;
    expect(firstSignal.aborted).toBe(false);

    rerender("dunakanyar");
    expect(firstSignal.aborted).toBe(true);
    await settle();
    expect(ref.current!.groups[0].hits[0].name).toBe("Duna Zrt.");

    await act(async () => {
      resolveFirst(response("STALE Kft."));
    });
    expect(ref.current!.groups[0].hits[0].name).toBe("Duna Zrt.");
  });

  it("drops its hits when the query falls below 3 characters", async () => {
    mockApiFetch.mockResolvedValue(response("Duna Kft."));
    const { ref, rerender } = mount("duna");
    await settle();
    expect(ref.current!.groups).toHaveLength(1);
    rerender("du");
    expect(ref.current!.groups).toEqual([]);
    expect(ref.current!.status).toBe("idle");
  });

  it("reports a 429 as rate_limited with the seconds to wait (test 41)", async () => {
    mockApiFetch.mockRejectedValue(new ApiError("rate_limited", 429, undefined, { error: "rate_limited", retryAfterSeconds: 42 }));
    const { ref } = mount("duna");
    await settle();
    expect(ref.current!.status).toBe("rate_limited");
    expect(ref.current!.retryAfterSeconds).toBe(42);
    expect(ref.current!.groups).toEqual([]);
  });

  it("reports other failures as error and retry() searches again (test 41)", async () => {
    mockApiFetch.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(response("Duna Kft."));
    const { ref } = mount("duna");
    await settle();
    expect(ref.current!.status).toBe("error");
    await act(async () => {
      ref.current!.retry();
    });
    await settle();
    expect(mockApiFetch).toHaveBeenCalledTimes(2);
    expect(ref.current!.status).toBe("ready");
  });

  it("an aborted request is not an error", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    mockApiFetch.mockRejectedValue(abort);
    const { ref } = mount("duna");
    await settle();
    expect(ref.current!.status).not.toBe("error");
  });

  it("reset() drops remote hits (cleared on blur, never persisted)", async () => {
    mockApiFetch.mockResolvedValue(response("Duna Kft."));
    const { ref } = mount("duna");
    await settle();
    act(() => ref.current!.reset());
    expect(ref.current!.groups).toEqual([]);
    expect(ref.current!.status).toBe("idle");
  });
});

describe("resolvePartnerPick", () => {
  beforeEach(() => mockApiFetch.mockReset());

  it("POSTs the token and returns the full address", async () => {
    mockApiFetch.mockResolvedValue({ name: "Kiss Ede e.v.", address: "Magán utca 5." });
    expect(await resolvePartnerPick("tok")).toMatchObject({ address: "Magán utca 5." });
    expect(mockApiFetch).toHaveBeenCalledWith("/api/partners/resolve", { method: "POST", body: JSON.stringify({ pickToken: "tok" }) });
  });

  it("returns null on any failure so the caller can fall back to name + adószám", async () => {
    mockApiFetch.mockRejectedValue(new ApiError("nope", 404));
    expect(await resolvePartnerPick("tok")).toBeNull();
  });
});
