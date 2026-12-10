import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { makeInvoice } from "@/__tests__/fixtures/invoices";
import { PAPER_LAYOUT_DEBOUNCE_MS, usePaperLayout, type PaperLayoutState } from "@/hooks/usePaperLayout";
import { PDF_PREVIEW_TIMEOUT_MS } from "@/hooks/useInvoicePdfPreview";

jest.mock("@/lib/auth-url", () => ({ getAuthBaseUrl: () => "https://app.test" }));

const list = (n: number, logo?: { hash: string; dataUri: string }) => ({
  v: 1,
  pageSize: { w: 595.28, h: 841.89 },
  pages: [[{ kind: "text", n }]],
  regions: [],
  fonts: [],
  ...(logo ? { logo } : {}),
});
const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);

let state: PaperLayoutState;
function Probe({ invoice }: { invoice: ReturnType<typeof makeInvoice> }) {
  state = usePaperLayout(invoice);
  return null;
}

const flush = () => act(async () => {});
const fetchMock = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
});
afterEach(() => jest.useRealTimers());

describe("usePaperLayout", () => {
  it("asks at once the first time, then debounces later edits", async () => {
    fetchMock.mockImplementation(() => ok(list(1)));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<Probe invoice={makeInvoice({ clientName: "A" })} />);
    });
    act(() => void jest.advanceTimersByTime(0));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://app.test/api/invoices/preview/layout");
    expect(state.list).toMatchObject({ v: 1 });
    expect(state.loading).toBe(false);

    act(() => tree.update(<Probe invoice={makeInvoice({ clientName: "AB" })} />));
    act(() => void jest.advanceTimersByTime(PAPER_LAYOUT_DEBOUNCE_MS - 1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => tree.update(<Probe invoice={makeInvoice({ clientName: "ABC" })} />));
    act(() => void jest.advanceTimersByTime(PAPER_LAYOUT_DEBOUNCE_MS));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2); // one request for the two quick edits
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).invoice.clientName).toBe("ABC");
  });

  it("aborts a stale request when a newer edit arrives", async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise(() => {});
    });
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<Probe invoice={makeInvoice({ clientName: "A" })} />);
    });
    act(() => void jest.advanceTimersByTime(0));
    expect(signals[0]!.aborted).toBe(false);
    act(() => tree.update(<Probe invoice={makeInvoice({ clientName: "B" })} />));
    expect(signals[0]!.aborted).toBe(true);
  });

  it("keeps the last good list when a later request fails, and retry asks again", async () => {
    fetchMock.mockImplementationOnce(() => ok(list(1))).mockImplementationOnce(() =>
      Promise.resolve({ ok: false, statusText: "Server Error", json: () => Promise.resolve({ error: "boom" }) } as Response)
    );
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<Probe invoice={makeInvoice({ clientName: "A" })} />);
    });
    act(() => void jest.advanceTimersByTime(0));
    await flush();
    act(() => tree.update(<Probe invoice={makeInvoice({ clientName: "B" })} />));
    act(() => void jest.advanceTimersByTime(PAPER_LAYOUT_DEBOUNCE_MS));
    await flush();
    expect(state.error).toBe("boom");
    expect(state.list).toMatchObject({ pages: [[{ n: 1 }]] });

    fetchMock.mockImplementation(() => ok(list(3)));
    act(() => state.retry());
    act(() => void jest.advanceTimersByTime(PAPER_LAYOUT_DEBOUNCE_MS));
    await flush();
    expect(state.error).toBeNull();
    expect(state.list).toMatchObject({ pages: [[{ n: 3 }]] });
  });

  it("times out a hung request but keeps what it had", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    act(() => void TestRenderer.create(<Probe invoice={makeInvoice()} />));
    act(() => void jest.advanceTimersByTime(0));
    act(() => void jest.advanceTimersByTime(PDF_PREVIEW_TIMEOUT_MS));
    expect(state.error).toMatch(/timed out/);
    expect(state.loading).toBe(false);
  });

  it("sends the known logo hash and reuses the cached logo when the reply leaves it out", async () => {
    const logo = { hash: "abc123", dataUri: "data:image/png;base64,AAAA" };
    fetchMock.mockImplementationOnce(() => ok(list(1, logo))).mockImplementationOnce(() => ok(list(2)));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<Probe invoice={makeInvoice({ clientName: "A" })} />);
    });
    act(() => void jest.advanceTimersByTime(0));
    await flush();
    expect(state.logoUri).toBe(logo.dataUri);
    act(() => tree.update(<Probe invoice={makeInvoice({ clientName: "B" })} />));
    act(() => void jest.advanceTimersByTime(PAPER_LAYOUT_DEBOUNCE_MS));
    await flush();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).knownLogoHash).toBe("abc123");
    expect(state.logoUri).toBe(logo.dataUri);
  });
});
