import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

const mockSetParams = jest.fn();
const mockReplace = jest.fn();
let mockParams: { q?: string } = {};
jest.mock("expo-router", () => ({
  router: { setParams: (...a: unknown[]) => mockSetParams(...a), replace: (...a: unknown[]) => mockReplace(...a) },
  useLocalSearchParams: () => mockParams,
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "hu" } }),
}));

import { useHelpSearch, HELP_SEARCH_DEBOUNCE_MS } from "@/hooks/useHelpSearch";

type Api = ReturnType<typeof useHelpSearch>;

function mount(options?: Parameters<typeof useHelpSearch>[0]) {
  const ref: { current: Api | null } = { current: null };
  function Probe() {
    ref.current = useHelpSearch(options);
    return null;
  }
  act(() => {
    TestRenderer.create(<Probe />);
  });
  return ref as { current: Api };
}

describe("useHelpSearch", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockParams = {};
  });
  afterEach(() => jest.useRealTimers());

  it("seeds the field from the URL q and searches immediately", () => {
    mockParams = { q: "sztorno" };
    const api = mount();
    expect(api.current.input).toBe("sztorno");
    expect(api.current.query).toBe("sztorno");
    expect(api.current.results.length).toBeGreaterThan(0);
    expect(api.current.active).toBe(true);
  });

  it("debounces typing before searching and before touching the URL", () => {
    const api = mount();
    act(() => api.current.setInput("sztorno"));
    expect(api.current.query).toBe("");
    expect(mockSetParams).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(HELP_SEARCH_DEBOUNCE_MS - 1);
    });
    expect(api.current.query).toBe("");
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(api.current.query).toBe("sztorno");
    expect(api.current.results[0].video.slug).toBe("sztorno-szamla");
    expect(mockSetParams).toHaveBeenCalledWith({ q: "sztorno" });
  });

  it("flags a one-character query as too short and does not search", () => {
    const api = mount();
    act(() => {
      api.current.setInput("s");
    });
    act(() => {
      jest.advanceTimersByTime(HELP_SEARCH_DEBOUNCE_MS);
    });
    expect(api.current.tooShort).toBe(true);
    expect(api.current.active).toBe(false);
    expect(api.current.results).toEqual([]);
  });

  it("clearing the field removes q from the URL", () => {
    mockParams = { q: "szamla" };
    const api = mount();
    act(() => api.current.clear());
    expect(api.current.input).toBe("");
    expect(mockSetParams).toHaveBeenCalledWith({ q: undefined });
  });

  it("on a video page, a new query navigates to the search page instead", () => {
    const api = mount({ navigateOnSearch: true });
    act(() => {
      api.current.setInput("arfolyam");
    });
    act(() => {
      jest.advanceTimersByTime(HELP_SEARCH_DEBOUNCE_MS);
    });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: "/help", params: { q: "arfolyam" } });
    expect(mockSetParams).not.toHaveBeenCalled();
  });
});
