// Render tests for the help centre's main screen: desktop two-pane, search,
// the hidden coming_soon entries (direct URL, TOC, related, search) and the
// phone layout with the TOC sheet toggle.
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

import { HelpScreen } from "@/components/help/HelpScreen";
import { byTestID, json, press, render } from "@/components/help/test-helpers";

const HIDDEN_SLUGS = ["barion-fizetesi-link", "banki-kivonat-importalasa", "ai-asszisztens", "webshop-bovitmeny-beallitasa"];
const HIDDEN_TEXT = ["Barion", "Banki kivonat", "AI asszisztens", "Webshop-bővítmény", "WooCommerce"];

beforeEach(() => {
  mockWidth = 1440;
  mockParams = {};
  mockPush.mockClear();
});

describe("HelpScreen — desktop", () => {
  it("shows the TOC and the first video by importance with the placeholder poster and the written guide", () => {
    const tree = render(<HelpScreen />);
    const text = json(tree);
    expect(byTestID(tree, "help-toc")).not.toHaveLength(0);
    expect(byTestID(tree, "help-poster")).not.toHaveLength(0);
    expect(text).toContain("Számla kiállítása");
    expect(byTestID(tree, "help-steps")).not.toHaveLength(0);
    expect(byTestID(tree, "help-transcript")).not.toHaveLength(0);
    expect(byTestID(tree, "help-results")).toHaveLength(0);
  });

  it("empty query state: no results region and no minimum-length hint", () => {
    const text = json(render(<HelpScreen />));
    expect(text).not.toContain("help.searchMinChars");
    expect(text).not.toContain("help.noResultsTitle");
  });

  it("a one-character query shows the minimum-length hint and keeps the normal screen", () => {
    mockParams = { q: "s" };
    const tree = render(<HelpScreen />);
    expect(json(tree)).toContain("help.searchMinChars");
    expect(byTestID(tree, "help-poster")).not.toHaveLength(0);
  });

  it("with q=sztorno the results replace the player and the TOC shows match counts", () => {
    mockParams = { q: "sztorno" };
    const tree = render(<HelpScreen />);
    expect(byTestID(tree, "help-results")).not.toHaveLength(0);
    expect(byTestID(tree, "help-poster")).toHaveLength(0);
    expect(json(tree)).toContain("help.matchCount");
    expect(byTestID(tree, "help-result-card-sztorno-szamla")).not.toHaveLength(0);
  });

  it("no-result state for a term with no match", () => {
    mockParams = { q: "qzxqzxq" };
    const tree = render(<HelpScreen />);
    expect(json(tree)).toContain("help.noResultsTitle");
    expect(byTestID(tree, "help-results")).toHaveLength(0);
  });

  it("searching a coming_soon term (barion) gives the plain no-result state with no teaser", () => {
    mockParams = { q: "barion" };
    const text = json(render(<HelpScreen />));
    expect(text).toContain("help.noResultsTitle");
    expect(text).not.toContain("Fizetési link Barionnal");
    expect(text).not.toContain("help.comingSoon{");
  });

  it("a deep link t=65 selects the matching chapter and marks the 1:05 cue", () => {
    const tree = render(<HelpScreen slug="szamla-kiallitasa" t="65" />);
    const cues = tree.root.findAll((n) => n.props?.["aria-current"] === "true");
    expect(new Set(cues.map((n) => n.props.testID))).toEqual(new Set(["help-cue-65"]));
    const selected = tree.root.findAll((n) => n.props?.accessibilityState?.selected === true && /^help-chapter-/.test(String(n.props.testID)));
    expect(new Set(selected.map((n) => n.props.testID))).toEqual(new Set(["help-chapter-65"]));
  });

  it("clicking a chapter marks its transcript cue instead of seeking a video", () => {
    const tree = render(<HelpScreen slug="szamla-kiallitasa" />);
    press(tree, "help-chapter-130");
    const cues = tree.root.findAll((n) => n.props?.["aria-current"] === "true");
    expect(new Set(cues.map((n) => n.props.testID))).toEqual(new Set(["help-cue-130"]));
  });
});

describe("HelpScreen — coming_soon entries are hidden", () => {
  it.each(HIDDEN_SLUGS)("direct URL /help/%s shows the not-found state and leaks no title", (slug) => {
    const tree = render(<HelpScreen slug={slug} />);
    const text = json(tree);
    expect(text).toContain("help.notFoundTitle");
    expect(byTestID(tree, "help-poster")).toHaveLength(0);
    for (const hidden of HIDDEN_TEXT) expect(text).not.toContain(hidden);
  });

  it("an unknown slug is the same not-found state", () => {
    expect(json(render(<HelpScreen slug="nincs-ilyen" />))).toContain("help.notFoundTitle");
  });

  it("the TOC and every video page's related list never mention a hidden entry", () => {
    const toc = json(render(<HelpScreen />));
    for (const hidden of HIDDEN_TEXT) expect(toc).not.toContain(hidden);
    for (const slug of ["szamla-kiallitasa", "sztorno-szamla", "api-kulcsok", "dijbekero"]) {
      const text = json(render(<HelpScreen slug={slug} />));
      for (const hidden of HIDDEN_TEXT) expect(text).not.toContain(hidden);
    }
  });
});

describe("HelpScreen — phone", () => {
  beforeEach(() => {
    mockWidth = 375;
  });

  it("/help is the list page: grouped TOC, search, and no player", () => {
    const tree = render(<HelpScreen />);
    expect(byTestID(tree, "help-toc")).not.toHaveLength(0);
    expect(byTestID(tree, "help-poster")).toHaveLength(0);
    expect(byTestID(tree, "help-toc-toggle")).toHaveLength(0);
  });

  it("a video page has the topic select that opens the TOC sheet and closes it again", () => {
    const tree = render(<HelpScreen slug="szamla-kiallitasa" />);
    expect(byTestID(tree, "help-poster")).not.toHaveLength(0);
    expect(json(tree)).not.toContain("help.tocSheetTitle");
    const toggle = byTestID(tree, "help-toc-toggle")[0];
    expect(toggle.props["aria-haspopup"]).toBe("dialog");
    expect(json(tree)).toContain("Bizonylatok kiállítása");
    press(tree, "help-toc-toggle");
    expect(json(tree)).toContain("help.tocSheetTitle");
    expect(byTestID(tree, "help-toc")).not.toHaveLength(0);
    press(tree, "help-toc-item-sztorno-szamla");
    expect(mockPush).toHaveBeenCalledWith("/help/sztorno-szamla");
    expect(json(tree)).not.toContain("help.tocSheetTitle");
  });

  it("the Lépések | Átirat control shows steps first and switches to the transcript", () => {
    const tree = render(<HelpScreen slug="szamla-kiallitasa" />);
    expect(byTestID(tree, "help-steps")).not.toHaveLength(0);
    expect(byTestID(tree, "help-transcript")).toHaveLength(0);
    press(tree, "help-segment-transcript");
    expect(byTestID(tree, "help-transcript")).not.toHaveLength(0);
    expect(byTestID(tree, "help-steps")).toHaveLength(0);
  });

  it("a phone not-found state offers the way back to the list", () => {
    const tree = render(<HelpScreen slug="barion-fizetesi-link" />);
    expect(json(tree)).toContain("help.notFoundTitle");
    press(tree, "help-not-found-back");
    expect(mockPush).toHaveBeenCalledWith("/help");
  });
});
