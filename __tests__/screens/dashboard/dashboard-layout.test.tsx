// __tests__/screens/dashboard/dashboard-layout.test.tsx
// Főoldal layout (owner feedback 2026-12-08: "lots of empty space, unclear what to do"):
// from a 1100px CONTAINER one KPI row (Kintlévőség | received | VAT), then recent invoices
// beside a side column with next steps; quick-action tiles under the KPI cards (2026-12-09),
// and no assistant card on the page (the AI button beside the bell replaced it).
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), replace: jest.fn(), back: jest.fn() },
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: "hu", changeLanguage: jest.fn() },
  }),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});

jest.mock("@/db", () => ({
  db: {
    select: jest.fn(() => ({
      from: jest.fn(() => ({
        where: jest.fn(() => ({
          orderBy: jest.fn().mockResolvedValue([]),
        })),
      })),
    })),
  },
}));

jest.mock("@/lib/auth-client", () => ({
  useSession: () => ({
    data: { user: { id: "user-1", name: "Test", email: "test@example.com" } },
  }),
  signOut: jest.fn(),
}));

jest.mock("@/lib/api/client", () => ({
  apiFetch: jest.fn().mockResolvedValue({}),
}));

jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({
    foreground: "#000",
    muted: "#666",
    primary: "#4f46e5",
    accentForeground: "#fff",
  }),
}));

const mockDashboard = {
  summary: {
    revenue: 0,
    revenuePaidCount: 0,
    paidTotal: 0,
    navFailedCount: 0,
    outstanding: 1000,
    overdueTotal: 250,
    issuedTotal: 0,
    estimatedVat: 0,
    overdueCount: 1,
    oldestOverdueDays: 0,
    recentInvoices: [] as unknown[],
  },
  draftCount: 0,
  outstandingCount: 4,
  paidCount: 0,
  loading: false,
  error: null,
  refresh: jest.fn(),
};
jest.mock("@/hooks/useDashboardSummary", () => ({
  useDashboardSummary: () => mockDashboard,
}));

jest.mock("@/components/dashboard/M2mDemoCard", () => ({ M2mDemoCard: () => null }));
jest.mock("@/components/dashboard/NextActionsCard", () => ({
  NextActionsCard: (props: { showTitle?: boolean }) => {
    const { View } = require("react-native");
    return <View testID="dashboard-next-steps" showTitle={props.showTitle ?? true} />;
  },
}));
jest.mock("@/components/dashboard/RecentInvoices", () => ({ RecentInvoices: () => null }));

jest.mock("@/components/layout/ScreenLayout", () => ({
  ScreenLayout: ({ header, children }: { header?: React.ReactNode; children?: React.ReactNode }) => (
    <>
      {header}
      {children}
    </>
  ),
}));

const mockUi = require("@/__tests__/mocks/gluestack-ui");
jest.mock("@/components/ui/box", () => mockUi);
jest.mock("@/components/ui/vstack", () => mockUi);
jest.mock("@/components/ui/hstack", () => mockUi);
jest.mock("@/components/ui/card", () => mockUi);
jest.mock("@/components/ui/text", () => mockUi);
jest.mock("@/components/ui/pressable", () => mockUi);
jest.mock("@/components/ui/badge", () => mockUi);
jest.mock("@/components/ui/button", () => ({
  Button: mockUi.Button,
  ButtonText: mockUi.ButtonText,
  ButtonSpinner: mockUi.View,
}));
jest.mock("@/components/ui/heading", () => ({ Heading: mockUi.Heading }));

// Deferred `require` (not a static `import`): a static `import` here would be
// hoisted above the `const mockUi = require(...)` line above (ES import
// hoisting runs before any other top-level statement), so the screen's
// transitive `@/components/ui/button` etc. imports would resolve their mock
// factories while `mockUi` is still undefined.
const DashboardScreen = require("@/app/(app)/dashboard/index").default;

function render() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<DashboardScreen />);
  });
  return renderer;
}

function measure(renderer: TestRenderer.ReactTestRenderer, width: number) {
  const node = renderer.root.findAll(
    (n) => n.props.testID === "dashboard-top-row" && typeof n.props.onLayout === "function",
  )[0];
  expect(node).toBeTruthy();
  act(() => {
    node.props.onLayout({ nativeEvent: { layout: { width, height: 400, x: 0, y: 0 } } });
  });
}

function ids(renderer: TestRenderer.ReactTestRenderer, within: string) {
  const root = renderer.root.findAll((n) => n.props.testID === within)[0];
  return root ? root.findAll((n) => typeof n.props.testID === "string").map((n) => n.props.testID as string) : [];
}

describe("Főoldal layout (redesign 2026-12-08)", () => {
  it("container >= 1100: one KPI row (Kintlévőség, received, VAT) stretched to the same height", () => {
    const renderer = render();
    measure(renderer, 1110);
    const grid = renderer.root.findAll((n) => n.props.testID === "dashboard-grid")[0];
    expect(grid.props.className).toContain("items-stretch");
    const kids = ids(renderer, "dashboard-grid");
    expect(kids).toContain("dashboard-col-outstanding");
    expect(kids).toContain("dashboard-stat-received");
    expect(kids).toContain("dashboard-stat-vat");
    expect(kids).not.toContain("dashboard-next-steps");
  });

  it("container >= 1100: recent invoices and next steps sit side by side below, next steps with its title", () => {
    const renderer = render();
    measure(renderer, 1110);
    const lower = ids(renderer, "dashboard-lower");
    expect(lower).toContain("dashboard-col-recent");
    expect(lower).toContain("dashboard-col-side");
    expect(lower).toContain("dashboard-next-steps");
    const section = renderer.root.findAll((n) => n.props.testID === "dashboard-next-steps")[0];
    expect(section.props.showTitle).toBe(true);
  });

  it("container < 1100: hero, stats, then next steps and recent stacked (no side column)", () => {
    const renderer = render();
    measure(renderer, 1099);
    expect(ids(renderer, "dashboard-grid")).not.toContain("dashboard-next-steps");
    expect(renderer.root.findAll((n) => n.props.testID === "dashboard-col-side")).toHaveLength(0);
    expect(renderer.root.findAll((n) => n.props.testID === "dashboard-next-steps")).not.toHaveLength(0);
  });

  it("shows the quick actions and opens their route", () => {
    const renderer = render();
    const tile = renderer.root.findAll((n) => n.props.testID === "dashboard-quick-newInvoice" && typeof n.props.onPress === "function")[0];
    expect(tile).toBeTruthy();
    act(() => tile.props.onPress());
    expect(mockPush).toHaveBeenCalledWith("/invoices/new");
  });

  it("puts the quick actions under the KPI cards, above recent invoices, and has no assistant card", () => {
    const renderer = render();
    measure(renderer, 1110);
    const order = renderer.root
      .findAll((n) => typeof n.type === "string" && ["dashboard-top-row", "dashboard-quick-newInvoice", "dashboard-lower"].includes(n.props.testID))
      .map((n) => n.props.testID);
    expect(order.indexOf("dashboard-top-row")).toBeLessThan(order.indexOf("dashboard-quick-newInvoice"));
    expect(order.indexOf("dashboard-quick-newInvoice")).toBeLessThan(order.indexOf("dashboard-lower"));
    expect(JSON.stringify(renderer.toJSON())).not.toContain("assistant-bar");
  });

  it("not yet measured: renders the narrow layout", () => {
    const renderer = render();
    expect(renderer.root.findAll((n) => n.props.testID === "dashboard-col-side")).toHaveLength(0);
  });
});
