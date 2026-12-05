const mockPush = jest.fn();
let mockPathname = "/invoices/new";
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a) },
  usePathname: () => mockPathname,
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k}${JSON.stringify(o)}` : k), i18n: { language: "hu" } }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: (_t, name) => (props: object) => <View testID={`icon-${String(name)}`} {...props} /> });
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#666", faint: "#999", primary: "#36c" }) }));
for (const m of ["box", "pressable", "text"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { HelpLink } from "@/components/help/HelpLink";
import { byTestID, press, render } from "@/components/help/test-helpers";

describe("HelpLink", () => {
  beforeEach(() => mockPush.mockClear());

  it("renders for /invoices/new with the video title in its label and deep-links to it", () => {
    mockPathname = "/invoices/new";
    const tree = render(<HelpLink />);
    const link = byTestID(tree, "help-link")[0];
    expect(link.props.accessibilityLabel).toBe('help.linkLabel{"title":"Számla kiállítása"}');
    press(tree, "help-link");
    expect(mockPush).toHaveBeenCalledWith("/help/szamla-kiallitasa");
  });

  it.each([
    ["/receipts/new", "nyugta-kiallitasa"],
    ["/settings/nav", "nav-online-szamla-bekotese"],
    ["/bulk", "tomeges-feltoltes-es-export"],
    ["/settings/access", "csapattagok-es-szerepkorok"],
    ["/settings/api-keys", "api-kulcsok"],
    ["/settings/reminders", "email-kuldes-es-emlekeztetok"],
  ])("maps %s to %s", (path, slug) => {
    mockPathname = path;
    const tree = render(<HelpLink />);
    press(tree, "help-link");
    expect(mockPush).toHaveBeenCalledWith(`/help/${slug}`);
  });

  it("renders nothing for a route without a live video", () => {
    mockPathname = "/admin";
    expect(render(<HelpLink />).toJSON()).toBeNull();
  });
});
