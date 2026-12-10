const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k}${JSON.stringify(o)}` : k), i18n: { language: "hu" } }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: (_t, name) => (props: object) => <View testID={`icon-${String(name)}`} {...props} /> });
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#666", faint: "#999", primary: "#36c" }) }));
for (const m of ["box", "pressable", "text", "heading", "hstack", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { HelpToc } from "@/components/help/HelpToc";
import { byTestID, json, press, render } from "@/components/help/test-helpers";

const HIDDEN_TITLES = [
  "Fizetési link Barionnal",
  "Banki kivonat importálása",
  "AI asszisztens",
  "Webshop-bővítmény",
  "Barion",
];

describe("HelpToc", () => {
  beforeEach(() => mockPush.mockClear());

  it("groups the live videos by topic with the spec counts (3, 5, 2, 2, 3)", () => {
    const tree = render(<HelpToc locale="hu" selectedSlug="szamla-kiallitasa" />);
    const counts = ["getting-started", "issuing", "corrections", "sending", "data-team"].map((id) => {
      const group = byTestID(tree, `help-toc-group-${id}`)[0];
      const items = group.findAll((n) => typeof n.props?.testID === "string" && n.props.testID.startsWith("help-toc-item-") && typeof n.props.onPress === "function");
      return new Set(items.map((n) => n.props.testID)).size;
    });
    expect(counts).toEqual([3, 5, 2, 2, 3]);
    const text = json(tree);
    expect(text).toContain("Első lépések");
    expect(text).toContain("Adatok és csapat");
  });

  it("marks only the selected video with aria-current=page", () => {
    const tree = render(<HelpToc locale="hu" selectedSlug="sztorno-szamla" />);
    const current = tree.root.findAll((n) => n.props?.["aria-current"] === "page");
    expect(new Set(current.map((n) => n.props.testID))).toEqual(new Set(["help-toc-item-sztorno-szamla"]));
  });

  it("never contains a coming_soon title", () => {
    const text = json(render(<HelpToc locale="hu" />));
    for (const title of HIDDEN_TITLES) expect(text).not.toContain(title);
    for (const slug of ["barion-fizetesi-link", "banki-kivonat-importalasa", "ai-asszisztens", "webshop-bovitmeny-beallitasa"]) {
      expect(byTestID(render(<HelpToc locale="hu" />), `help-toc-item-${slug}`)).toHaveLength(0);
    }
  });

  it("shows match counts instead of durations in search mode and navigates with q", () => {
    const tree = render(<HelpToc locale="hu" counts={{ "sztorno-szamla": 7 }} query="sztorno" />);
    expect(json(tree)).toContain('help.matchCount{\\"count\\":7}');
    press(tree, "help-toc-item-sztorno-szamla");
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/help/[slug]", params: { slug: "sztorno-szamla", q: "sztorno" } });
  });
});
