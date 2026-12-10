const mockPush = jest.fn();
const mockOpenURL = jest.fn();
let mockSupportEmail: string | null = null;
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k}${JSON.stringify(o)}` : k), i18n: { language: "hu" } }),
}));
jest.mock("@/lib/support-email", () => ({ getSupportEmail: () => mockSupportEmail }));
jest.mock("react-native/Libraries/Linking/Linking", () => ({ __esModule: true, default: { openURL: (...a: unknown[]) => mockOpenURL(...a) } }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: (_t, name) => (props: object) => <View testID={`icon-${String(name)}`} {...props} /> });
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#666", faint: "#999", primary: "#36c" }) }));
for (const m of ["box", "pressable", "text", "heading", "hstack", "vstack", "button"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { HelpSearchResults } from "@/components/help/HelpSearchResults";
import { byTestID, json, press, render } from "@/components/help/test-helpers";
import { searchHelp } from "@/lib/help/search";

describe("HelpSearchResults — results", () => {
  beforeEach(() => mockPush.mockClear());

  it("renders one card per video with the ranked order and the hidden count header", () => {
    const { results, exact } = searchHelp("sztorno", "hu");
    const tree = render(<HelpSearchResults results={results} exact={exact} query="sztorno" locale="hu" />);
    expect(json(tree)).toContain(`help.resultsCount{\\"count\\":${results.length},\\"q\\":\\"sztorno\\"}`);
    const cards = tree.root.findAll((n) => typeof n.props?.testID === "string" && /^help-result-card-/.test(n.props.testID) && typeof n.type !== "string");
    expect(cards[0].props.testID).toBe("help-result-card-sztorno-szamla");
  });

  it("links every hit with the timestamp t and the query q", () => {
    const { results } = searchHelp("sztorno", "hu");
    const tree = render(<HelpSearchResults results={results} exact query="sztorno" locale="hu" />);
    const first = results[0];
    const hit = first.hits.find((h) => h.atSeconds !== null)!;
    press(tree, `help-hit-${first.video.slug}-${first.hits.indexOf(hit)}`);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/help/[slug]",
      params: { slug: first.video.slug, t: String(hit.atSeconds), q: "sztorno" },
    });
  });

  it("uses the similar-results heading for an OR fallback", () => {
    const { results, exact } = searchHelp("sztorno xyzzyq", "hu");
    const tree = render(<HelpSearchResults results={results} exact={exact} query="sztorno xyzzyq" locale="hu" />);
    expect(json(tree)).toContain("help.similarHeading");
  });
});

describe("HelpSearchResults — no results", () => {
  it("shows the empty state with common topics, and no contact link when the support e-mail is unset", () => {
    mockSupportEmail = null;
    const tree = render(<HelpSearchResults results={[]} exact query="barion" locale="hu" />);
    const text = json(tree);
    expect(text).toContain('help.noResultsTitle{\\"q\\":\\"barion\\"}');
    expect(text).toContain("help.noResultsText");
    expect(text).toContain("help.commonTopics");
    expect(byTestID(tree, "help-contact-link")).toHaveLength(0);
    expect(text).not.toContain("mailto");
    expect(text).not.toContain("help.contactUs");
  });

  it("shows the contact link only when a support e-mail is configured", () => {
    mockSupportEmail = "help@example.test";
    const tree = render(<HelpSearchResults results={[]} exact query="barion" locale="hu" />);
    expect(json(tree)).toContain("help.contactUs");
    press(tree, "help-contact-link");
    expect(mockOpenURL).toHaveBeenCalledWith("mailto:help@example.test");
    mockSupportEmail = null;
  });

  it("offers only live videos as common topics", () => {
    const tree = render(<HelpSearchResults results={[]} exact query="zzzz" locale="hu" />);
    const chips = tree.root.findAll((n) => typeof n.props?.testID === "string" && n.props.testID.startsWith("help-topic-chip-") && typeof n.props.onPress === "function");
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) expect(chip.props.testID).not.toMatch(/barion|banki|asszisztens|webshop/);
  });
});
