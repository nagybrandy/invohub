// lib/ui/focus-element.ts
// Moves keyboard / screen-reader focus to an element after the control that had
// it unmounted (e.g. the confirm card's buttons disappearing). Web: DOM focus
// (the node needs tabIndex -1). Native: accessibility focus.
import { AccessibilityInfo, findNodeHandle, Platform } from "react-native";

export function focusElement(node: unknown): void {
  if (!node) return;
  if (Platform.OS === "web") {
    (node as { focus?: () => void }).focus?.();
    return;
  }
  try {
    const handle = findNodeHandle(node as Parameters<typeof findNodeHandle>[0]);
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  } catch {
    // Focus management is best effort; never break the screen over it.
  }
}
