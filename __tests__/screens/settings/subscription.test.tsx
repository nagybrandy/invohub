// __tests__/screens/settings/subscription.test.tsx
// Előfizetés: day-one (no Stripe keys) state, CTA matrix, return-from-Stripe
// banners and polling, read-only roles, load error, native.
import * as React from "react";
import { Platform } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import type { BillingStatus } from "@/lib/billing/view";

const mockRefetch = jest.fn(async () => null);
const mockPoll = jest.fn(async () => false);
const mockStartCheckout = jest.fn();
const mockOpenPortal = jest.fn();
const mockSetParams = jest.fn();
let mockHook: { status: BillingStatus | null; loading: boolean; error: string | null };
let mockActions: { pending: string | null; error: boolean };
let mockParams: { billing?: string; interval?: string } = {};

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "hu" },
  }),
}));
jest.mock("expo-router", () => ({
  router: { setParams: (...a: unknown[]) => mockSetParams(...a) },
  useLocalSearchParams: () => mockParams,
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/hooks/useBillingStatus", () => ({
  useBillingStatus: () => ({ ...mockHook, refetch: mockRefetch, poll: mockPoll }),
}));
jest.mock("@/hooks/useBillingActions", () => ({
  useBillingActions: () => ({ ...mockActions, startCheckout: mockStartCheckout, openPortal: mockOpenPortal, clearError: jest.fn() }),
}));
jest.mock("@/lib/ui/use-measured-width", () => ({
  useMeasuredWidth: () => ({ width: 1000, measured: true, onLayout: () => undefined }),
}));
jest.mock("@/components/ui/segmented-control", () => {
  const { Pressable, View } = require("react-native");
  return {
    SegmentedControl: ({ options, onChange }: { options: { value: string; testID: string }[]; onChange: (v: string) => void }) => (
      <View>
        {options.map((o) => (
          <Pressable key={o.value} testID={o.testID} onPress={() => onChange(o.value)} />
        ))}
      </View>
    ),
  };
});
jest.mock("@/components/ui/button", () => {
  const { Pressable, Text, View } = require("react-native");
  return {
    Button: ({ children, onPress, isDisabled, testID, ...rest }: Record<string, unknown> & { children?: React.ReactNode }) => (
      <Pressable testID={testID as string} onPress={onPress as () => void} disabled={Boolean(isDisabled)} {...(rest as object)}>
        {children}
      </Pressable>
    ),
    ButtonText: Text,
    ButtonSpinner: View,
  };
});
for (const m of ["box", "heading", "pressable", "text"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import SubscriptionSettingsScreen from "@/app/(app)/settings/subscription";

const status = (over: Partial<BillingStatus> = {}): BillingStatus => ({
  configured: true,
  purchasable: { alap: { monthly: true, yearly: true }, pro: { monthly: true, yearly: true }, uzlet: { monthly: true, yearly: true } },
  enforcement: true,
  canManage: true,
  hasCustomer: false,
  state: "free",
  plan: "free",
  subscribedPlan: null,
  interval: null,
  currentPeriodEnd: null,
  graceEndsAt: null,
  grandfatherEndsAt: null,
  usage: { documents: { used: 8, limit: 15 } },
  periodResetsAt: "2027-01-01T00:00:00.000Z",
  limitReached: false,
  ...over,
});
const dayOne = () =>
  status({
    configured: false,
    enforcement: false,
    state: "grandfathered",
    usage: { documents: { used: 8, limit: null } },
    purchasable: { alap: { monthly: false, yearly: false }, pro: { monthly: false, yearly: false }, uzlet: { monthly: false, yearly: false } },
  });

function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<SubscriptionSettingsScreen />);
  });
  const all = (id: string) => tree.root.findAll((n) => n.props?.testID === id);
  const json = () => JSON.stringify(tree.toJSON());
  return { tree, all, json };
}
const press = (node: TestRenderer.ReactTestInstance) => act(() => node.props.onPress());

beforeEach(() => {
  jest.clearAllMocks();
  mockHook = { status: status(), loading: false, error: null };
  mockActions = { pending: null, error: false };
  mockParams = {};
  mockPoll.mockReturnValue(new Promise(() => undefined) as never);
  jest.replaceProperty(Platform, "OS", "web");
});

describe("SubscriptionSettingsScreen", () => {
  it("has the title and lead from the settings navigation", () => {
    const { json } = render();
    expect(json()).toContain("settingsPages.items.subscription.title");
    expect(json()).toContain("settingsPages.items.subscription.lead");
  });

  it("day one (no keys, enforcement off, beta): calm state, nothing clickable that could fail", () => {
    mockHook.status = dayOne();
    const { all, json, tree } = render();
    expect(json()).toContain("subscription.plans.beta");
    expect(all("subscription-banner-notConfigured")).not.toHaveLength(0);
    for (const plan of ["alap", "pro", "uzlet"]) {
      expect(all(`plan-soon-${plan}`)).not.toHaveLength(0);
      expect(all(`plan-cta-${plan}`)).toHaveLength(0);
    }
    expect(all("plan-action-manage")).toHaveLength(0);
    // beta card offers only the "view plans" scroll action, which makes no request
    expect(tree.root.findAll((n) => n.props?.testID === "plan-action-viewPlans")).not.toHaveLength(0);
    expect(tree.root.findAll((n) => n.props?.accessibilityRole === "progressbar")).toHaveLength(0);
    expect(json()).not.toContain("handoff");
    expect(all("handoff-note")).toHaveLength(0);
    expect(mockStartCheckout).not.toHaveBeenCalled();
    expect(mockOpenPortal).not.toHaveBeenCalled();
  });

  it("free account: choosing a plan starts checkout with the selected interval", () => {
    const { all } = render();
    press(all("plan-cta-pro")[0]);
    expect(mockStartCheckout).toHaveBeenCalledWith("pro", "monthly");
    press(all("interval-yearly")[0]);
    press(all("plan-cta-alap")[0]);
    expect(mockStartCheckout).toHaveBeenLastCalledWith("alap", "yearly");
    expect(all("handoff-note")).not.toHaveLength(0);
  });

  it("preselects the interval chosen on the pricing page (?interval=yearly)", () => {
    mockParams = { interval: "yearly" };
    const { all } = render();
    press(all("plan-cta-pro")[0]);
    expect(mockStartCheckout).toHaveBeenCalledWith("pro", "yearly");
  });

  it("ignores an unknown ?interval value", () => {
    mockParams = { interval: "weekly" };
    const { all } = render();
    press(all("plan-cta-pro")[0]);
    expect(mockStartCheckout).toHaveBeenCalledWith("pro", "monthly");
  });

  it("free account shows the usage meter as a progressbar with used / limit", () => {
    const { tree } = render();
    const bar = tree.root.findAll((n) => n.props?.accessibilityRole === "progressbar")[0];
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 15, now: 8, text: "8 / 15" });
  });

  it("subscribed account changes plan and manages in the portal, never in checkout", () => {
    mockHook.status = status({ state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true, interval: "monthly", currentPeriodEnd: "2027-01-04T00:00:00.000Z", usage: { documents: { used: 42, limit: null } } });
    const { all } = render();
    press(all("plan-cta-alap")[0]);
    expect(mockOpenPortal).toHaveBeenCalledTimes(1);
    press(all("plan-action-manage")[0]);
    expect(mockOpenPortal).toHaveBeenCalledTimes(2);
    expect(mockStartCheckout).not.toHaveBeenCalled();
  });

  it("disables every CTA while one request is in flight", () => {
    mockActions.pending = "checkout:pro:monthly";
    const { all } = render();
    expect(all("plan-cta-alap")[0].props.isDisabled).toBe(true);
    expect(all("plan-cta-pro")[0].props.isDisabled).toBe(true);
  });

  it("read-only roles see the page without any action button", () => {
    mockHook.status = status({ canManage: false, state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true, usage: { documents: { used: 3, limit: null } } });
    const { all, json, tree } = render();
    expect(all("subscription-banner-readOnly")).not.toHaveLength(0);
    expect(tree.root.findAll((n) => /^plan-(cta|action)/.test(String(n.props?.testID)))).toHaveLength(0);
    expect(json()).toContain("subscription.plans.pro");
  });

  it("coming-soon rows show the label and a Hamarosan chip, no per-plan values", () => {
    const { all } = render();
    for (const key of ["bankMatching", "aiAssistant", "webshop"]) {
      const row = all(`table-row-${key}`)[0]
        .findAll((n) => (n.type as unknown) === "Text")
        .flatMap((n) => n.children.map(String))
        .join("|");
      expect(row).toContain(`subscription.table.${key}`);
      expect(row).toContain("subscription.chip.soon");
      expect(row).not.toContain("subscription.plans.");
    }
  });

  it("shows the Stripe-receipt note and never promises a Hungarian invoice", () => {
    const { json } = render();
    expect(json()).toContain("subscription.payment.receipt");
    expect(json()).not.toContain("subscriptionInvoice");
  });

  it("load error shows a retry banner and keeps the plan table", () => {
    mockHook = { status: null, loading: false, error: "boom" };
    const { all } = render();
    expect(all("subscription-banner-loadError")).not.toHaveLength(0);
    press(all("subscription-banner-retry")[0]);
    expect(mockRefetch).toHaveBeenCalled();
    expect(all("subscription-plans")).not.toHaveLength(0);
    expect(all("plan-cta-alap")).toHaveLength(0);
  });

  it("returning from a successful checkout while still unpaid: processing banner, polling, param stripped", () => {
    mockParams = { billing: "success" };
    const { all } = render();
    expect(mockSetParams).toHaveBeenCalledWith({ billing: undefined });
    expect(all("subscription-banner-processing")).not.toHaveLength(0);
    expect(mockPoll).toHaveBeenCalledWith(expect.objectContaining({ everyMs: 2000, maxMs: 30000 }));
  });

  it("returning from a successful checkout once paid: success banner, no polling", () => {
    mockParams = { billing: "success" };
    mockHook.status = status({ state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true, usage: { documents: { used: 1, limit: null } } });
    const { all } = render();
    expect(all("subscription-banner-success")).not.toHaveLength(0);
    expect(mockPoll).not.toHaveBeenCalled();
  });

  it("cancelled checkout shows the neutral banner", () => {
    mockParams = { billing: "cancelled" };
    const { all } = render();
    expect(all("subscription-banner-cancelled")).not.toHaveLength(0);
  });

  it("native apps hide purchase and portal buttons and show a neutral status banner", () => {
    jest.replaceProperty(Platform, "OS", "ios");
    mockHook.status = status({ state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true, usage: { documents: { used: 1, limit: null } } });
    const { all, tree } = render();
    expect(tree.root.findAll((n) => /^plan-(cta|action)/.test(String(n.props?.testID)))).toHaveLength(0);
    expect(all("subscription-banner-native")).not.toHaveLength(0);
  });

  it("native apps show no prices, plan table or payment wording (App Store 3.1.1)", () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const { all, json } = render();
    expect(all("subscription-plans-section")).toHaveLength(0);
    expect(all("payment-note")).toHaveLength(0);
    expect(all("payment-receipt-note")).toHaveLength(0);
    expect(all("usage-compare-hint")).toHaveLength(0);
    expect(json()).not.toMatch(/plan-price-/);
    // Current plan and usage stay visible.
    expect(all("usage-documents")).not.toHaveLength(0);
  });

  it("disables every checkout CTA while the return from Stripe is still processing", () => {
    mockParams = { billing: "success" };
    const { all } = render();
    for (const plan of ["alap", "pro", "uzlet"]) expect(all(`plan-cta-${plan}`)[0].props.isDisabled).toBe(true);
  });

  it("after 30 s without a state change the processing banner offers a refresh", async () => {
    mockParams = { billing: "success" };
    mockPoll.mockResolvedValue(false as never);
    let r!: ReturnType<typeof render>;
    await act(async () => {
      r = render();
      await Promise.resolve();
    });
    expect(r.all("subscription-banner-processing")).not.toHaveLength(0);
    const refresh = r.all("subscription-banner-refresh");
    expect(refresh).not.toHaveLength(0);
    await act(async () => refresh[0].props.onPress());
    expect(mockRefetch).toHaveBeenCalled();
  });

  it("shows no refresh button while polling is still running", () => {
    mockParams = { billing: "success" };
    expect(render().all("subscription-banner-refresh")).toHaveLength(0);
  });

  it("native banner renders its real copy (not a missing key)", () => {
    jest.replaceProperty(Platform, "OS", "ios");
    mockHook.status = status({ state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true, usage: { documents: { used: 1, limit: null } } });
    const texts = render().tree.root.findAll((n) => (n.type as unknown) === "Text").flatMap((n) => n.children.map(String));
    expect(texts).toContain("subscription.native.title");
    expect(texts).toContain("subscription.native.body");
    expect(texts).not.toContain("subscription.banner.native.title");
  });

  it("subscribed account with Stripe unconfigured: calm, no portal or manage button", () => {
    mockHook.status = status({ configured: false, state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true, usage: { documents: { used: 1, limit: null } } });
    const { tree } = render();
    expect(tree.root.findAll((n) => /^plan-action/.test(String(n.props?.testID)) || ["plan-cta-alap", "plan-cta-uzlet", "plan-cta-free"].includes(String(n.props?.testID)))).toHaveLength(0);
  });

  it("banner buttons and the compare link have a 44px touch area", () => {
    mockHook = { status: null, loading: false, error: "boom" };
    expect(String(render().all("subscription-banner-retry")[0].props.className)).toContain("min-h-11");
    mockHook = { status: status({ usage: { documents: { used: 13, limit: 15 } } }), loading: false, error: null };
    const link = render().all("usage-compare-hint")[0];
    expect(String(link.props.className)).toContain("min-h-11");
  });
});
