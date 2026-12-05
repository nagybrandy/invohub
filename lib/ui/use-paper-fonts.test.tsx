import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { PAPER_FONT_TIMEOUT_MS, usePaperFonts } from "@/lib/ui/use-paper-fonts";

const mockLoaded = new Set<string>();
const mockLoadAsync = jest.fn();
jest.mock("expo-font", () => ({
  isLoaded: (name: string) => mockLoaded.has(name),
  loadAsync: (map: Record<string, unknown>) => mockLoadAsync(map),
}));

function Probe({ names, out }: { names: string[] | undefined; out: { ready?: boolean } }) {
  out.ready = usePaperFonts(names);
  return null;
}

beforeEach(() => {
  mockLoaded.clear();
  mockLoadAsync.mockReset();
});

describe("usePaperFonts", () => {
  it("is ready at once when nothing is needed or everything is loaded", () => {
    const out: { ready?: boolean } = {};
    act(() => void TestRenderer.create(<Probe names={undefined} out={out} />));
    expect(out.ready).toBe(true);
    mockLoaded.add("InvoHubSans");
    act(() => void TestRenderer.create(<Probe names={["InvoHubSans"]} out={out} />));
    expect(out.ready).toBe(true);
    expect(mockLoadAsync).not.toHaveBeenCalled();
  });

  it("loads only the missing, known names and turns ready afterwards", async () => {
    let resolve!: () => void;
    mockLoadAsync.mockReturnValue(new Promise<void>((r) => (resolve = r)));
    mockLoaded.add("InvoHubSans");
    const out: { ready?: boolean } = {};
    act(() => void TestRenderer.create(<Probe names={["InvoHubSans", "IHPaper-classic-head700", "Helvetica"]} out={out} />));
    expect(out.ready).toBe(false);
    expect(Object.keys(mockLoadAsync.mock.calls[0]![0])).toEqual(["IHPaper-classic-head700"]);
    await act(async () => {
      mockLoaded.add("IHPaper-classic-head700");
      resolve();
    });
    expect(out.ready).toBe(true);
  });

  it("a font that fails to load does not block the canvas", async () => {
    mockLoadAsync.mockRejectedValue(new Error("offline"));
    const out: { ready?: boolean } = {};
    await act(async () => void TestRenderer.create(<Probe names={["IHPaper-round-body400"]} out={out} />));
    expect(out.ready).toBe(true);
  });

  it("gives up on a font that never settles after the timeout", async () => {
    jest.useFakeTimers();
    try {
      mockLoadAsync.mockReturnValue(new Promise<void>(() => {}));
      const out: { ready?: boolean } = {};
      await act(async () => void TestRenderer.create(<Probe names={["IHPaper-round-body400"]} out={out} />));
      expect(out.ready).toBe(false);
      await act(async () => {
        jest.advanceTimersByTime(PAPER_FONT_TIMEOUT_MS + 1);
      });
      expect(out.ready).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
