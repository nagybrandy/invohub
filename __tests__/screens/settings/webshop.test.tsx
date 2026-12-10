// __tests__/screens/settings/webshop.test.tsx
// Settings > Webshop kapcsolatok: platform list, read-only for non-managers,
// one-time key reveal, rotate / disconnect through the confirm dialog.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});

let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({ useLocalSearchParams: () => mockParams }));

const mockCreate = jest.fn();
const mockRotate = jest.fn();
const mockDisconnect = jest.fn();
const mockRefresh = jest.fn();
let mockState: Record<string, unknown>;
jest.mock("@/hooks/useWebshopConnections", () => ({
  useWebshopConnections: () => mockState,
}));

import { Linking } from "react-native";
import WebshopSettingsScreen from "@/app/(app)/settings/webshop";

const conn = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  platform: "woocommerce",
  name: "Egy nagyon hosszú nevű webshop amelynek a neve biztosan nem fér el egy sorban a telefonon",
  shopUrl: "https://minta.hu",
  displayStatus: "active",
  maskedKey: "ih_pk_…4f2a",
  pluginVersion: null,
  lastSeenAt: null,
  lastOrderAt: "2026-12-04T10:00:00Z",
  createdAt: "2026-11-01T00:00:00Z",
  counters: { received: 3, drafts: 2, finalized: 1 },
  ...over,
});

function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<WebshopSettingsScreen />);
  });
  const all = (id: string) => tree.root.findAll((n) => n.props?.testID === id);
  const has = (id: string) => all(id).length > 0;
  return { tree, all, has };
}

async function press(node: TestRenderer.ReactTestInstance) {
  await act(async () => {
    node.props.onPress?.();
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockState = {
    connections: [conn()],
    canManage: true,
    loading: false,
    error: null,
    refresh: mockRefresh,
    create: mockCreate,
    rotate: mockRotate,
    disconnect: mockDisconnect,
  };
});

describe("WebshopSettingsScreen", () => {
  it("lists WooCommerce with a connect button and the other platforms as Hamarosan without one", () => {
    const { has } = render();
    expect(has("webshop-connect-woocommerce")).toBe(true);
    for (const id of ["shopify", "unas", "shoprenter"]) {
      expect(has(`webshop-coming-soon-${id}`)).toBe(true);
      expect(has(`webshop-connect-${id}`)).toBe(false);
    }
  });

  it("truncates the shop name to one line", () => {
    const { tree } = render();
    const card = tree.root.findByProps({ testID: "webshop-connection-c1" });
    const texts = card.findAll((n) => n.props?.numberOfLines === 1);
    expect(texts.length).toBeGreaterThanOrEqual(2);
  });

  it("owner/admin see rotate and disconnect on the card", () => {
    const { has } = render();
    expect(has("webshop-rotate-c1")).toBe(true);
    expect(has("webshop-disconnect-c1")).toBe(true);
  });

  it("accountant/viewer see the list read-only: no connect, rotate or disconnect", () => {
    mockState.canManage = false;
    const { has } = render();
    expect(has("webshop-connection-c1")).toBe(true);
    expect(has("webshop-read-only")).toBe(true);
    expect(has("webshop-connect-woocommerce")).toBe(false);
    expect(has("webshop-rotate-c1")).toBe(false);
    expect(has("webshop-disconnect-c1")).toBe(false);
  });

  it("shows the empty text when nothing is connected", () => {
    mockState.connections = [];
    expect(render().has("webshop-no-connections")).toBe(true);
  });

  it("creates a connection and shows the secret once, with the once-only note", async () => {
    mockCreate.mockResolvedValue({ connectionId: "c9", publicKey: "ih_pk_abc", secretKey: "ih_sk_topsecret" });
    const { tree, all, has } = render();
    await press(all("webshop-connect-woocommerce")[0]);
    expect(has("webshop-connect-form")).toBe(true);
    act(() => {
      all("webshop-name")[0].props.onChangeText("Minta Bolt");
      all("webshop-url")[0].props.onChangeText("minta.hu");
    });
    await press(all("webshop-create")[0]);
    expect(mockCreate).toHaveBeenCalledWith({ platform: "woocommerce", name: "Minta Bolt", shopUrl: "minta.hu" });
    expect(has("webshop-one-time-key")).toBe(true);
    expect(has("webshop-secret-once")).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain("ih_pk_abc:ih_sk_topsecret");
    // One combined, copyable value: no separate public/secret rows.
    expect(all("webshop-combined-key").length).toBeGreaterThan(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain("Nyilvános kulcs");
    // Dismissing removes the secret from the screen for good.
    await press(all("webshop-key-done")[0]);
    expect(JSON.stringify(tree.toJSON())).not.toContain("ih_sk_topsecret");
  });

  it("shows an error and no key when creating fails", async () => {
    mockCreate.mockRejectedValue(new Error("x"));
    const { all, has } = render();
    await press(all("webshop-connect-woocommerce")[0]);
    await press(all("webshop-create")[0]);
    expect(has("webshop-form-error")).toBe(true);
    expect(has("webshop-one-time-key")).toBe(false);
  });

  it("rotating a key asks for confirmation, then reveals the new key once", async () => {
    mockRotate.mockResolvedValue({ publicKey: "ih_pk_new", secretKey: "ih_sk_newsecret" });
    const { tree, all, has } = render();
    await press(all("webshop-rotate-c1")[0]);
    expect(mockRotate).not.toHaveBeenCalled();
    await press(all("webshop-rotate-dialog-confirm")[0]);
    expect(mockRotate).toHaveBeenCalledWith("c1");
    expect(has("webshop-one-time-key")).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain("ih_pk_new:ih_sk_newsecret");
  });

  it("disconnecting needs the confirm dialog", async () => {
    mockDisconnect.mockResolvedValue(undefined);
    const { all } = render();
    await press(all("webshop-disconnect-c1")[0]);
    expect(mockDisconnect).not.toHaveBeenCalled();
    await press(all("webshop-disconnect-dialog-confirm")[0]);
    expect(mockDisconnect).toHaveBeenCalledWith("c1");
  });

  describe("Shopify", () => {
    const openURL = () => jest.spyOn(Linking, "openURL").mockResolvedValue(true);

    it("stays 'coming soon' until the server offers it", () => {
      mockState.shopifyConnect = false;
      expect(render().has("webshop-connect-shopify")).toBe(false);
      mockState.shopifyConnect = true;
      const { has } = render();
      expect(has("webshop-connect-shopify")).toBe(true);
      expect(has("webshop-coming-soon-shopify")).toBe(false);
    });

    it("hands a normalized shop address to Shopify's approval page", async () => {
      const spy = openURL();
      mockState.shopifyConnect = true;
      const { all, has } = render();
      await press(all("webshop-connect-shopify")[0]);
      expect(has("webshop-shopify-form")).toBe(true);
      act(() => all("webshop-shopify-domain")[0].props.onChangeText("https://admin.shopify.com/store/demo-bolt/orders"));
      await press(all("webshop-shopify-continue")[0]);
      expect(spy).toHaveBeenCalledWith(expect.stringMatching(/\/api\/shopify\/install\?shop=demo-bolt\.myshopify\.com$/));
    });

    it("refuses a custom domain without leaving the app", async () => {
      const spy = openURL();
      mockState.shopifyConnect = true;
      const { all, has } = render();
      await press(all("webshop-connect-shopify")[0]);
      act(() => all("webshop-shopify-domain")[0].props.onChangeText("mybolt.hu"));
      await press(all("webshop-shopify-continue")[0]);
      expect(has("webshop-shopify-error")).toBe(true);
      expect(spy).not.toHaveBeenCalled();
    });

    it("read-only roles get no Shopify button", () => {
      mockState.shopifyConnect = true;
      mockState.canManage = false;
      expect(render().has("webshop-connect-shopify")).toBe(false);
    });

    it("shows the result of the Shopify round trip and ignores unknown codes", () => {
      mockParams = { shopify: "connected" };
      expect(render().has("webshop-shopify-result-connected")).toBe(true);
      mockParams = { shopify: "shopTaken" };
      expect(render().has("webshop-shopify-result-shopTaken")).toBe(true);
      mockParams = { shopify: "<script>" };
      const { all } = render();
      expect(all("webshop-shopify-result-<script>").length).toBe(0);
    });

    it("opens the form prefilled when the install started from Shopify", () => {
      mockState.shopifyConnect = true;
      mockParams = { shopifyShop: "demo-bolt.myshopify.com" };
      const { all } = render();
      expect(all("webshop-shopify-domain")[0].props.value).toBe("demo-bolt.myshopify.com");
    });

    it("a Shopify connection card has no key to replace", () => {
      mockState.connections = [conn({ platform: "shopify", maskedKey: null })];
      const { has } = render();
      expect(has("webshop-rotate-c1")).toBe(false);
      expect(has("webshop-disconnect-c1")).toBe(true);
    });
  });
});
