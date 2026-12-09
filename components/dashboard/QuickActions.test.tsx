// components/dashboard/QuickActions.test.tsx
// Főoldal "Gyors műveletek" (owner feedback 2026-12-08: it was not clear what can be done on
// the page): four labelled tiles that go straight to the create / import screens.
import TestRenderer, { act } from "react-test-renderer";
import { QUICK_ACTIONS, QuickActions } from "@/components/dashboard/QuickActions";
import { routes } from "@/lib/navigation";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#1", muted: "#2" }) }));
for (const m of ["box", "hstack", "text", "pressable", "vstack", "heading"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

function render(onOpen = jest.fn()) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<QuickActions onOpen={onOpen} />);
  });
  return { r, onOpen };
}

describe("QuickActions", () => {
  it("offers new invoice, receipt, partner and bank statement, in that order", () => {
    expect(QUICK_ACTIONS.map((a) => a.href)).toEqual([routes.newInvoice, routes.newReceipt, routes.newClient, routes.bankStatement]);
  });

  it("renders a labelled 44px+ tile per action with its description", () => {
    const { r } = render();
    const tiles = QUICK_ACTIONS.map((a) => r.root.findAll((n) => n.props.testID === `dashboard-quick-${a.key}` && typeof n.props.onPress === "function")[0]);
    expect(tiles.every(Boolean)).toBe(true);
    for (const tile of tiles) {
      expect(tile.props.accessibilityRole).toBe("link");
      expect(tile.props.className).toContain("min-h-[64px]");
    }
    const json = JSON.stringify(r.toJSON());
    expect(json).toContain("home.quick.title");
    expect(json).toContain("home.quick.newInvoiceDesc");
  });

  it("opens the action's route", () => {
    const { r, onOpen } = render();
    const tile = r.root.findAll((n) => n.props.testID === "dashboard-quick-newReceipt" && typeof n.props.onPress === "function")[0];
    act(() => tile.props.onPress());
    expect(onOpen).toHaveBeenCalledWith(routes.newReceipt);
  });

  it("wraps: tiles share a row on desktop and fall to two per row on a phone", () => {
    const { r } = render();
    const row = r.root.findAll((n) => n.props.testID === "dashboard-quick-actions")[0];
    expect(row.props.className).toContain("flex-wrap");
    const tile = r.root.findAll((n) => n.props.testID === "dashboard-quick-newInvoice" && typeof n.props.onPress === "function")[0];
    expect(tile.props.className).toContain("min-w-[150px]");
    expect(tile.props.className).toContain("flex-1");
  });
});
