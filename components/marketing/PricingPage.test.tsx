// components/marketing/PricingPage.test.tsx
// The public pricing page: prices come from PLANS, yearly = 10x monthly,
// not-yet-live features carry only a "coming soon" badge, and every CTA leads
// to registration (no checkout on the public page).
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { PLAN_IDS, PLANS } from "@/lib/billing/plans";
import { formatHuf } from "@/lib/billing/format";
import { grossOf } from "@/lib/billing/comparison";
import { FEATURE_STATUS } from "@/lib/features/status";

const mockPush = jest.fn();
let mockSession: unknown = null;
jest.mock("@/lib/auth-client", () => ({ useSession: () => ({ data: mockSession }) }));
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("react-i18next", () => {
  const hu = require("@/lib/i18n/locales/hu").default;
  const resolve = (key: string): unknown =>
    key.split(".").reduce<any>((n, p) => (n && typeof n === "object" ? n[p] : undefined), hu);
  return {
    useTranslation: () => ({
      t: (key: string, vars?: Record<string, string | number>) => {
        const v = resolve(key);
        if (typeof v !== "string") return key;
        return v.replace(/\{\{(\w+)\}\}/g, (_m, n) => String(vars?.[n] ?? ""));
      },
      i18n: { language: "hu" },
    }),
  };
});
jest.mock("@/components/marketing/PublicPage", () => ({
  PublicPage: ({ children }: { children: React.ReactNode }) => {
    const { View } = require("react-native");
    return <View>{children}</View>;
  },
}));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ foreground: "#000", muted: "#555", primary: "#00f" }) }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => {
  const m = require("@/__tests__/mocks/gluestack-ui");
  return { Button: m.Pressable, ButtonText: m.Text };
});

import { PricingScreen } from "@/components/marketing/PricingPage";

function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<PricingScreen />);
  });
  return tree;
}
const json = (t: TestRenderer.ReactTestRenderer) => JSON.stringify(t.toJSON());
const byId = (t: TestRenderer.ReactTestRenderer, id: string) => t.root.findAll((n) => n.props?.testID === id);
const nb = (s: string) => s;

describe("PricingScreen", () => {
  beforeEach(() => mockPush.mockClear());

  it("shows four plan cards with monthly net and gross prices from PLANS", () => {
    const tree = render();
    for (const plan of PLAN_IDS) expect(byId(tree, `pricing-card-${plan}`).length).toBeGreaterThan(0);
    const text = json(tree);
    for (const plan of ["alap", "pro", "uzlet"] as const) {
      const net = PLANS[plan].price.monthly;
      expect(text).toContain(nb(formatHuf(net)));
      expect(text).toContain(nb(formatHuf(grossOf(net))));
    }
  });

  it("switches to yearly prices (10x monthly)", () => {
    const tree = render();
    const yearly = byId(tree, "pricing-interval-yearly").find((n) => typeof n.props.onPress === "function")!;
    act(() => yearly.props.onPress());
    expect(PLANS.pro.price.yearly).toBe(PLANS.pro.price.monthly * 10);
    expect(json(tree)).toContain(nb(formatHuf(PLANS.pro.price.yearly)));
  });

  it("states the beta terms", () => {
    const text = json(render());
    expect(text).toContain("2027. június 30-ig");
    expect(text).toContain("30 nappal");
  });

  it("renders coming-soon rows with a badge and no check or per-plan cells", () => {
    const tree = render();
    expect(FEATURE_STATUS.bankMatching).toBe("comingSoon");
    expect(byId(tree, "pricing-row-bankMatching").length).toBeGreaterThan(0);
    expect(byId(tree, "pricing-soon-bankMatching").length).toBeGreaterThan(0);
    expect(byId(tree, "pricing-cell-bankMatching-pro")).toHaveLength(0);
    expect(byId(tree, "pricing-check-bankMatching-pro")).toHaveLength(0);
  });

  it("gives check marks a text alternative and uses table roles", () => {
    const tree = render();
    const cells = byId(tree, "pricing-cell-nav-free");
    expect(cells[0].props.role).toBe("cell");
    expect(cells[0].props.accessibilityLabel).toBe("Benne van");
    expect(byId(tree, "pricing-cell-api-free")[0].props.accessibilityLabel).toBe("Nincs benne");
    expect(byId(tree, "pricing-table")[0].props.role).toBe("table");
    expect(tree.root.findAll((n) => n.props?.role === "row").length).toBeGreaterThan(3);
    expect(json(tree)).toContain("Nincs benne");
  });

  it("keeps five cells in every row, coming-soon rows included", () => {
    const tree = render();
    for (const key of ["documents", "bankMatching"]) {
      const row = byId(tree, `pricing-row-${key}`)[0];
      const cells = row.findAll((n) => n.props?.role === "cell" || n.props?.role === "rowheader");
      expect(cells.filter((n) => typeof n.type === "string")).toHaveLength(5);
    }
  });

  it("shows plain counts for users and the beta limits note", () => {
    const tree = render();
    expect(JSON.stringify(tree.toJSON())).not.toContain("1 db / hó");
    expect(byId(tree, "pricing-cell-users-free")[0].findAllByType(require("react-native").Text).map((n: any) => n.props.children)).toEqual(["1"]);
    expect(byId(tree, "pricing-limits-note").length).toBeGreaterThan(0);
  });

  it("sends every CTA to registration, never to checkout", () => {
    const tree = render();
    for (const plan of PLAN_IDS) {
      const cta = byId(tree, `pricing-cta-${plan}`).find((n) => typeof n.props.onPress === "function")!;
      act(() => cta.props.onPress());
      expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/login", params: { mode: "signup" } });
    }
  });

  it("sends a signed-in visitor to the dashboard from the free plan", () => {
    mockSession = { user: { id: "u1" } };
    const tree = render();
    const cta = byId(tree, "pricing-cta-free").find((n) => typeof n.props.onPress === "function")!;
    act(() => cta.props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith("/dashboard");
    mockSession = null;
  });

  it("sends a signed-in visitor from a paid plan to the Előfizetés screen with the chosen interval", () => {
    mockSession = { user: { id: "u1" } };
    const tree = render();
    const cta = byId(tree, "pricing-cta-pro").find((n) => typeof n.props.onPress === "function")!;
    act(() => cta.props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/settings/subscription", params: { interval: "monthly" } });
    const yearly = byId(tree, "pricing-interval-yearly").find((n) => typeof n.props.onPress === "function")!;
    act(() => yearly.props.onPress());
    const alap = byId(tree, "pricing-cta-alap").find((n) => typeof n.props.onPress === "function")!;
    act(() => alap.props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/settings/subscription", params: { interval: "yearly" } });
    mockSession = null;
  });
});
