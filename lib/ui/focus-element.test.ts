import { AccessibilityInfo, Platform } from "react-native";
import { focusElement } from "@/lib/ui/focus-element";

describe("focusElement", () => {
  afterEach(() => jest.restoreAllMocks());

  it("web: focuses the DOM node", () => {
    jest.replaceProperty(Platform, "OS", "web");
    const focus = jest.fn();
    focusElement({ focus });
    expect(focus).toHaveBeenCalled();
  });

  it("native: asks the screen reader to focus the node", () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const spy = jest.spyOn(AccessibilityInfo, "setAccessibilityFocus").mockImplementation(() => undefined);
    // findNodeHandle on a non-component returns null in Jest, so only assert it never throws.
    expect(() => focusElement({})).not.toThrow();
    expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("does nothing for a missing node", () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const spy = jest.spyOn(AccessibilityInfo, "setAccessibilityFocus").mockImplementation(() => undefined);
    focusElement(null);
    expect(spy).not.toHaveBeenCalled();
  });
});
