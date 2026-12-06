// components/ui/web-dom-props.ts
// Strips React Native props before spreading onto DOM elements (web / NativeWind).
type RecordProps = Record<string, unknown>;

/** RN View/Text props that must never reach a DOM node on web. */
const RN_DOM_BLOCKLIST = new Set([
  "style",
  "collapsable",
  "focusable",
  "accessible",
  "accessibilityLabel",
  "accessibilityRole",
  "accessibilityState",
  "accessibilityHint",
  "accessibilityActions",
  "accessibilityValue",
  "accessibilityLiveRegion",
  "accessibilityElementsHidden",
  "accessibilityViewIsModal",
  "importantForAccessibility",
  "accessibilityLabelledBy",
  "accessibilityLanguage",
  "nativeID",
  "testID",
  "hitSlop",
  "onLayout",
  "onStartShouldSetResponder",
  "onMoveShouldSetResponder",
  "onResponderGrant",
  "onResponderMove",
  "onResponderRelease",
  "onResponderTerminate",
  "onResponderTerminationRequest",
  "removeClippedSubviews",
  "needsOffscreenAlphaCompositing",
  "renderToHardwareTextureAndroid",
  "shouldRasterizeIOS",
  // RN <Text>-only truncation props — real work on native, invalid DOM
  // attributes on web (React warns and the browser ignores them anyway;
  // web truncation goes through className, e.g. `truncate`).
  "numberOfLines",
  "ellipsizeMode",
  "allowFontScaling",
  "adjustsFontSizeToFit",
  "minimumFontScale",
  // RN <Text selectable> — a real prop on native, a "non-boolean attribute"
  // warning on the DOM. The web Text turns it into the `select-text` class.
  "selectable",
]);

/** accessibilityState keys that have a DOM `aria-*` equivalent. */
const ARIA_STATE_KEYS = ["expanded", "checked", "selected", "disabled", "busy"] as const;

/**
 * Strips RN-only props and translates the ones that have a DOM equivalent:
 * `testID` -> `data-testid`, `accessibilityRole` -> `role`,
 * `accessibilityLabel` -> `aria-label`, `accessibilityState.*` -> `aria-*`.
 * Explicit DOM props (`role`, `aria-*`, `data-testid`, `id`) always win.
 */
export function webDomProps<T extends RecordProps>(props: T): RecordProps {
  const safe: RecordProps = {};
  for (const [key, value] of Object.entries(props)) {
    if (RN_DOM_BLOCKLIST.has(key)) continue;
    if (key.startsWith("accessibility")) continue;
    safe[key] = value;
  }
  const p = props as RecordProps;
  if (p.testID != null && safe["data-testid"] === undefined) safe["data-testid"] = p.testID;
  if (p.nativeID != null && safe.id === undefined) safe.id = p.nativeID;
  if (p.accessibilityRole != null && safe.role === undefined) safe.role = p.accessibilityRole;
  if (p.accessibilityLabel != null && safe["aria-label"] === undefined) {
    safe["aria-label"] = p.accessibilityLabel;
  }
  const state = p.accessibilityState;
  if (state && typeof state === "object") {
    for (const k of ARIA_STATE_KEYS) {
      const v = (state as RecordProps)[k];
      if (v !== undefined && safe[`aria-${k}`] === undefined) safe[`aria-${k}`] = v;
    }
  }
  return safe;
}

/**
 * Flatten RN style arrays for rare cases where `style` must be applied on web.
 * Prefer `className` instead of `style` on web.
 */
export function flattenStyleForWeb(
  style: unknown
): Record<string, unknown> | undefined {
  if (!style) return undefined;
  if (Array.isArray(style)) {
    const { StyleSheet } = require("react-native") as typeof import("react-native");
    return StyleSheet.flatten(style) as Record<string, unknown>;
  }
  if (typeof style === "object") {
    return style as Record<string, unknown>;
  }
  return undefined;
}
