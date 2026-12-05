// The two help routes render inside the app without throwing and wire the
// route params (slug, t) into the screen. The screens themselves are covered
// in components/help/HelpScreen.test.tsx.
import TestRenderer, { act } from "react-test-renderer";

let mockParams: Record<string, string | string[] | undefined> = {};
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/help",
  Slot: () => null,
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }),
}));
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});

const text = (tree: TestRenderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());

function render(Screen: () => JSX.Element) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<Screen />);
  });
  return tree;
}

describe("help routes", () => {
  it("/help renders the help centre", () => {
    mockParams = {};
    const Screen = require("@/app/(app)/help/index").default;
    expect(text(render(Screen))).toContain("help.title");
  });

  it("/help/[slug] renders the video for a live slug", () => {
    mockParams = { slug: "sztorno-szamla" };
    const Screen = require("@/app/(app)/help/[slug]").default;
    expect(text(render(Screen))).toContain("Sztornó számla készítése");
  });

  it("/help/[slug] shows the not-found state for a coming_soon slug", () => {
    mockParams = { slug: "barion-fizetesi-link" };
    const Screen = require("@/app/(app)/help/[slug]").default;
    const out = text(render(Screen));
    expect(out).toContain("help.notFoundTitle");
    expect(out).not.toContain("Barion");
  });

  it("/help/[slug]?t= passes the timestamp through", () => {
    mockParams = { slug: "szamla-kiallitasa", t: "65" };
    const Screen = require("@/app/(app)/help/[slug]").default;
    expect(text(render(Screen))).toContain("help-cue-65");
  });

  it("the layout renders a Slot", () => {
    const Layout = require("@/app/(app)/help/_layout").default;
    expect(render(Layout).toJSON()).toBeNull();
  });
});
