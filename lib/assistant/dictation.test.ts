// lib/assistant/dictation.ts: pure helpers shared by the web dictation hook and the composer.
import { ApiError } from "@/lib/api/client";
import { DICTATION_MIN_MS, dictationErrorOf, formatClock, pickRecorderMime } from "@/lib/assistant/dictation";

describe("pickRecorderMime", () => {
  it("prefers webm/opus, then ogg, then mp4 (Safari)", () => {
    expect(pickRecorderMime(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecorderMime((t) => t.startsWith("audio/ogg"))).toBe("audio/ogg;codecs=opus");
    expect(pickRecorderMime((t) => t === "audio/mp4")).toBe("audio/mp4");
  });

  it("is null when the browser can record none of them", () => {
    expect(pickRecorderMime(() => false)).toBeNull();
  });
});

describe("formatClock", () => {
  it("formats m:ss", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(7_400)).toBe("0:07");
    expect(formatClock(60_000)).toBe("1:00");
  });
});

describe("dictationErrorOf", () => {
  it("maps rate limit and budget to rateLimited, 503 to unavailable, everything else to failed", () => {
    expect(dictationErrorOf(new ApiError("x", 429, "rate_limited"))).toBe("rateLimited");
    expect(dictationErrorOf(new ApiError("x", 429, "token_budget"))).toBe("rateLimited");
    expect(dictationErrorOf(new ApiError("x", 503, "unavailable"))).toBe("unavailable");
    expect(dictationErrorOf(new ApiError("x", 413, "tooLarge"))).toBe("failed");
    expect(dictationErrorOf(new Error("network"))).toBe("failed");
  });
});

it("a recording under the minimum length is too short", () => {
  expect(DICTATION_MIN_MS).toBeGreaterThan(0);
  expect(DICTATION_MIN_MS).toBeLessThan(2_000);
});
