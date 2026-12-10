// components/help/focus.ts
// Web-only "scroll to and focus this element", used by the skip link and the
// poster's jump-to-steps button. It takes the element through a ref
// (react-native-web hands back the DOM node), so it does not depend on
// `id`/`nativeID` surviving the web wrappers. Returns false when there is
// nothing to focus (native, or no node yet).
import { Platform } from "react-native";

type FocusableNode = {
  setAttribute?: (name: string, value: string) => void;
  scrollIntoView?: (options: object) => void;
  focus?: () => void;
};

export function focusNode(node: unknown): boolean {
  if (Platform.OS !== "web" || !node) return false;
  const el = node as FocusableNode;
  el.setAttribute?.("tabindex", "-1");
  // No smooth scrolling: reduced-motion users must not get animation.
  el.scrollIntoView?.({ block: "start", behavior: "auto" });
  el.focus?.();
  return true;
}
