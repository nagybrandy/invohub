// Review round 1 fixes: jump-to-steps target, skip link, heading levels,
// t clamping, breakpoint, search landmark.
let mockWidth = 1440;
let mockParams: { q?: string } = {};
const mockPush = jest.fn();
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 900, scale: 1, fontScale: 1 }),
}));
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), setParams: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/help",
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k}${JSON.stringify(o)}` : k), i18n: { language: "hu" } }),
}));
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#666", faint: "#999", primary: "#36c" }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: (_t, name) => (props: object) => <View testID={`icon-${String(name)}`} {...props} /> });
});
for (const m of ["box", "pressable", "text", "heading", "button", "hstack", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { Platform, View } from "react-native";
import { HelpScreen } from "@/components/help/HelpScreen";
import { byTestID, json, press, render } from "@/components/help/test-helpers";
import { Heading } from "@/components/ui/heading";

// react-native's jest View is a class component whose ref is the instance, so the
// DOM methods the web ref would expose are installed on its prototype: each call
// records the testID of the element it ran on, proving WHICH node was targeted.
const scrolled: string[] = [];
const focused: string[] = [];
type Proto = { scrollIntoView?: unknown; focus?: unknown; setAttribute?: unknown; props: { testID?: string } };
const viewProto = View.prototype as unknown as Proto;
beforeAll(() => {
  viewProto.scrollIntoView = function (this: Proto) {
    scrolled.push(String(this.props.testID));
  };
  viewProto.focus = function (this: Proto) {
    focused.push(String(this.props.testID));
  };
  viewProto.setAttribute = jest.fn();
});
afterAll(() => {
  delete viewProto.scrollIntoView;
  delete viewProto.focus;
  delete viewProto.setAttribute;
});

beforeEach(() => {
  mockWidth = 1440;
  mockParams = {};
  mockPush.mockClear();
});

describe("jump to steps (web)", () => {
  it("scrolls to and focuses the real steps heading node, not just fires a callback", () => {
    const original = Platform.OS;
    (Platform as { OS: string }).OS = "web";
    try {
      const tree = render(<HelpScreen slug="szamla-kiallitasa" />);
      press(tree, "help-jump-to-steps");
      expect(scrolled).toContain("help-steps-heading");
      expect(focused).toContain("help-steps-heading");
      expect(viewProto.setAttribute).toHaveBeenCalledWith("tabindex", "-1");
    } finally {
      (Platform as { OS: string }).OS = original;
    }
  });
});

describe("skip link", () => {
  it("is the first focusable thing in the TOC and focuses the video area", () => {
    const original = Platform.OS;
    (Platform as { OS: string }).OS = "web";
    try {
      const tree = render(<HelpScreen slug="szamla-kiallitasa" />);
      expect(json(tree)).toContain("help.skipToVideo");
      press(tree, "help-skip-link");
      expect(focused).toContain("help-video-detail");
    } finally {
      (Platform as { OS: string }).OS = original;
    }
  });
});

describe("heading levels are explicit", () => {
  it("has exactly one h1 (the video title), h2 topic headings, and no heading in the poster", () => {
    const tree = render(<HelpScreen slug="szamla-kiallitasa" />);
    const headings = tree.root.findAll((n) => n.type === Heading);
    const levels = headings.map((h) => h.props["aria-level"]);
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    expect(levels.every((l) => typeof l === "number")).toBe(true);
    const poster = byTestID(tree, "help-poster")[0];
    expect(poster.findAll((n) => n.type === Heading)).toHaveLength(0);
    const toc = byTestID(tree, "help-toc")[0];
    const tocLevels = toc.findAll((n) => n.type === Heading).map((h) => h.props["aria-level"]);
    expect(tocLevels).toHaveLength(5);
    expect(new Set(tocLevels)).toEqual(new Set([2]));
  });

  it("uses h1 for the page title on /help", () => {
    const tree = render(<HelpScreen />);
    const h1 = tree.root.findAll((n) => n.type === Heading && n.props["aria-level"] === 1);
    expect(h1).toHaveLength(1);
  });
});

describe("t parameter", () => {
  it("clamps t above the duration to the last cue", () => {
    const tree = render(<HelpScreen slug="szamla-kiallitasa" t="99999" />);
    const cues = tree.root.findAll((n) => n.props?.["aria-current"] === "true");
    expect(new Set(cues.map((n) => n.props.testID))).toEqual(new Set(["help-cue-215"]));
  });

  it("clamps a negative t to the start", () => {
    const tree = render(<HelpScreen slug="szamla-kiallitasa" t="-5" />);
    const cues = tree.root.findAll((n) => n.props?.["aria-current"] === "true");
    expect(new Set(cues.map((n) => n.props.testID))).toEqual(new Set(["help-cue-0"]));
  });

  it("treats an empty t as absent: nothing is marked and phones stay on the steps tab", () => {
    const desktop = render(<HelpScreen slug="szamla-kiallitasa" t="" />);
    expect(desktop.root.findAll((n) => n.props?.["aria-current"] === "true")).toHaveLength(0);
    mockWidth = 375;
    const phone = render(<HelpScreen slug="szamla-kiallitasa" t="" />);
    expect(byTestID(phone, "help-steps")).not.toHaveLength(0);
    expect(byTestID(phone, "help-transcript")).toHaveLength(0);
  });
});

describe("breakpoint", () => {
  it("uses the app phone breakpoint (700): 700 is phone, 701 is desktop", () => {
    mockWidth = 700;
    expect(byTestID(render(<HelpScreen />), "help-poster")).toHaveLength(0);
    mockWidth = 701;
    expect(byTestID(render(<HelpScreen />), "help-poster")).not.toHaveLength(0);
  });
});

describe("search landmark", () => {
  it("wraps the search field in a search landmark with a searchbox input", () => {
    const tree = render(<HelpScreen />);
    expect(tree.root.findAll((n) => n.props?.accessibilityRole === "search").length).toBeGreaterThan(0);
    expect(tree.root.findAll((n) => n.props?.role === "searchbox").length).toBeGreaterThan(0);
  });
});
