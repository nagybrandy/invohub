/** @jest-environment jsdom */
// Launcher rules (plan §4.2): resume window, the web "current chat" memory, the dock
// preference and the ?ask= prefill parameter.
import {
  ASK_PARAM_MAX,
  DOCK_MIN_WIDTH,
  RESUME_WINDOW_MS,
  canDock,
  clearCurrentChat,
  isResumable,
  readCurrentChat,
  readDockPref,
  readAskParam,
  writeCurrentChat,
  writeDockPref,
} from "@/lib/assistant/launcher";

const NOW = Date.parse("2026-12-07T12:00:00Z");

describe("isResumable", () => {
  it("is true when the chat has messages and the last one is under 30 minutes old", () => {
    expect(isResumable({ hasMessages: true, lastActivityAt: NOW - 29 * 60_000, now: NOW })).toBe(true);
  });

  it("is false at or past 30 minutes", () => {
    expect(isResumable({ hasMessages: true, lastActivityAt: NOW - RESUME_WINDOW_MS, now: NOW })).toBe(false);
    expect(isResumable({ hasMessages: true, lastActivityAt: NOW - 2 * 60 * 60_000, now: NOW })).toBe(false);
  });

  it("is false for an empty chat or an unknown time", () => {
    expect(isResumable({ hasMessages: false, lastActivityAt: NOW, now: NOW })).toBe(false);
    expect(isResumable({ hasMessages: true, lastActivityAt: null, now: NOW })).toBe(false);
  });

  it("is false for a time in the future (clock skew is not a reason to resume forever)", () => {
    expect(isResumable({ hasMessages: true, lastActivityAt: NOW + 60 * 60_000, now: NOW })).toBe(false);
  });
});

describe("current chat memory (sessionStorage)", () => {
  beforeEach(() => sessionStorage.clear());

  it("round-trips the id and time", () => {
    writeCurrentChat({ id: "c1", at: NOW });
    expect(sessionStorage.getItem("invohub.assistant.current")).toBeTruthy();
    expect(readCurrentChat()).toEqual({ id: "c1", at: NOW });
  });

  it("clears", () => {
    writeCurrentChat({ id: "c1", at: NOW });
    clearCurrentChat();
    expect(readCurrentChat()).toBeNull();
  });

  it("ignores malformed values", () => {
    sessionStorage.setItem("invohub.assistant.current", "not json");
    expect(readCurrentChat()).toBeNull();
    sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: 5, at: "x" }));
    expect(readCurrentChat()).toBeNull();
    sessionStorage.setItem("invohub.assistant.current", JSON.stringify({ id: "", at: NOW }));
    expect(readCurrentChat()).toBeNull();
  });
});

describe("dock preference (localStorage)", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to the centred dialog", () => {
    expect(readDockPref()).toBe(false);
  });

  it("remembers docked and undocked", () => {
    writeDockPref(true);
    expect(localStorage.getItem("invohub.assistant.dock")).toBe("1");
    expect(readDockPref()).toBe(true);
    writeDockPref(false);
    expect(readDockPref()).toBe(false);
  });
});

describe("canDock", () => {
  it("only from 1280 px", () => {
    expect(DOCK_MIN_WIDTH).toBe(1280);
    expect(canDock(1279)).toBe(false);
    expect(canDock(1280)).toBe(true);
  });
});

describe("readAskParam", () => {
  it("returns the trimmed text", () => {
    expect(readAskParam("  Hogyan kapcsolom be a NAV-ot? ")).toBe("Hogyan kapcsolom be a NAV-ot?");
  });

  it("takes the first value of a repeated parameter", () => {
    expect(readAskParam(["első", "második"])).toBe("első");
  });

  it("rejects empty, missing and over-long values", () => {
    expect(readAskParam(undefined)).toBeNull();
    expect(readAskParam("   ")).toBeNull();
    expect(readAskParam([])).toBeNull();
    expect(ASK_PARAM_MAX).toBe(500);
    expect(readAskParam("a".repeat(500))).toBe("a".repeat(500));
    expect(readAskParam("a".repeat(501))).toBeNull();
  });
});
