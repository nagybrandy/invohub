// components/ui/web-dom-props.test.ts
import { webDomProps } from "@/components/ui/web-dom-props";

describe("webDomProps", () => {
  it("strips RN-only Text truncation props before they reach a DOM node", () => {
    const result = webDomProps({
      numberOfLines: 1,
      ellipsizeMode: "tail",
      allowFontScaling: false,
      className: "truncate",
      children: "Acme Kft.",
    });
    expect(result).not.toHaveProperty("numberOfLines");
    expect(result).not.toHaveProperty("ellipsizeMode");
    expect(result).not.toHaveProperty("allowFontScaling");
    expect(result).toEqual({ className: "truncate", children: "Acme Kft." });
  });

  it("strips RN's selectable before it reaches a DOM node", () => {
    const result = webDomProps({ selectable: true, className: "font-mono", children: "NAV-123" });
    expect(result).toEqual({ className: "font-mono", children: "NAV-123" });
  });

  it("maps testID to data-testid and nativeID to id", () => {
    const r = webDomProps({ testID: "dashboard-summary", nativeID: "n1" });
    expect(r).toEqual({ "data-testid": "dashboard-summary", id: "n1" });
  });

  it.each(["expanded", "checked", "selected", "disabled", "busy"])(
    "maps accessibilityState.%s to aria-%s (true and false)",
    (key) => {
      expect(webDomProps({ accessibilityState: { [key]: true } })).toEqual({ [`aria-${key}`]: true });
      expect(webDomProps({ accessibilityState: { [key]: false } })).toEqual({ [`aria-${key}`]: false });
    },
  );

  it("maps accessibilityRole and accessibilityLabel to role and aria-label", () => {
    expect(webDomProps({ accessibilityRole: "radio", accessibilityLabel: "Mind" })).toEqual({
      role: "radio",
      "aria-label": "Mind",
    });
  });

  it.each([
    ["imagebutton", "button"],
    ["adjustable", "slider"],
    ["none", "presentation"],
    ["image", "img"],
    ["togglebutton", "button"],
    ["radio", "radio"],
    ["link", "link"],
  ])("translates accessibilityRole %s to role %s", (rn, aria) => {
    expect(webDomProps({ accessibilityRole: rn }).role).toBe(aria);
  });

  it("maps header to heading with aria-level 2 unless given", () => {
    expect(webDomProps({ accessibilityRole: "header" })).toEqual({ role: "heading", "aria-level": 2 });
    expect(webDomProps({ accessibilityRole: "header", "aria-level": 1 })).toEqual({ role: "heading", "aria-level": 1 });
  });

  it("emits no role for RN-only text/summary and keeps explicit role winning", () => {
    expect(webDomProps({ accessibilityRole: "text" })).toEqual({});
    expect(webDomProps({ accessibilityRole: "summary" })).toEqual({});
    expect(webDomProps({ accessibilityRole: "header", role: "banner" }).role).toBe("banner");
  });

  it("togglebutton keeps aria-pressed from accessibilityState.checked", () => {
    expect(webDomProps({ accessibilityRole: "togglebutton", accessibilityState: { checked: true } })).toMatchObject({
      role: "button",
      "aria-pressed": true,
    });
  });

  it("passes aria-*, role and data-testid through and lets them win over RN props", () => {
    const r = webDomProps({
      "aria-expanded": true,
      "aria-checked": false,
      role: "tab",
      "data-testid": "explicit",
      testID: "ignored",
      accessibilityRole: "button",
      accessibilityState: { expanded: false },
    });
    expect(r).toEqual({ "aria-expanded": true, "aria-checked": false, role: "tab", "data-testid": "explicit" });
  });

  it("still strips style arrays and RN-only props", () => {
    const r = webDomProps({
      style: [{ padding: 1 }, { margin: 2 }],
      accessible: true,
      accessibilityHint: "h",
      accessibilityValue: { now: 1 },
      focusable: true,
      hitSlop: 4,
      onLayout: () => {},
      collapsable: false,
      className: "x",
    });
    expect(r).toEqual({ className: "x" });
  });

  it("keeps ordinary DOM-safe props untouched", () => {
    const result = webDomProps({ id: "x", className: "y", onClick: undefined });
    expect(result).toEqual({ id: "x", className: "y", onClick: undefined });
  });
});
