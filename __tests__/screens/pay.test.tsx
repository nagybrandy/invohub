// __tests__/screens/pay.test.tsx
// Public online invoice payment page: summary, Stripe hand-off, paid/unavailable/not-found states.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({ useLocalSearchParams: () => mockParams }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/marketing/PublicPage", () => {
  const actual = jest.requireActual("@/components/marketing/PublicPage");
  const { View } = require("react-native");
  return { ...actual, PublicPage: ({ children, testID }: { children?: React.ReactNode; testID?: string }) => <View testID={testID}>{children}</View> };
});
jest.mock("@/lib/auth-client", () => ({ useSession: () => ({ data: null }) }));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#000", ok: "#000", destructive: "#000" }) }));

import PublicPayScreen from "@/app/pay";

const TOKEN = "t".repeat(43);
const view = {
  sellerName: "Minta Kft.",
  invoiceNumber: "INV-2026-0007",
  documentType: "invoice",
  clientName: "Vevő",
  issueDate: "2026-12-01",
  dueDate: "2026-12-15",
  currency: "HUF",
  total: 12700,
  amountDue: 12700,
  language: "hu",
  state: "payable",
  providers: ["stripe"],
};
const fetchMock = jest.fn();
(global as unknown as { fetch: typeof fetchMock }).fetch = fetchMock;
const respond = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: async () => body });

async function render(redirect = jest.fn()) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<PublicPayScreen redirect={redirect} />);
    await new Promise((r) => setTimeout(r, 0));
  });
  const has = (id: string) => tree.root.findAll((n) => n.props?.testID === id).length > 0;
  const find = (id: string) => tree.root.findAll((n) => n.props?.testID === id && typeof n.type !== "string")[0];
  return { has, find, redirect };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { token: TOKEN };
});

describe("PublicPayScreen", () => {
  it("loads the invoice and hands off to Stripe Checkout", async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { invoice: view })).mockImplementationOnce(() => respond(200, { url: "https://checkout.stripe.test/x" }));
    const { find, redirect } = await render();
    expect(fetchMock).toHaveBeenCalledWith(`/api/pay?token=${TOKEN}`);
    await act(async () => {
      find("pay-button").props.onPress();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/pay", expect.objectContaining({ method: "POST", body: JSON.stringify({ token: TOKEN, provider: "stripe" }) }));
    expect(redirect).toHaveBeenCalledWith("https://checkout.stripe.test/x");
  });

  it("offers Barion next to Stripe and starts the chosen provider", async () => {
    fetchMock
      .mockImplementationOnce(() => respond(200, { invoice: { ...view, providers: ["stripe", "barion"] } }))
      .mockImplementationOnce(() => respond(200, { url: "https://secure.test.barion.com/Pay?id=p" }));
    const { find, redirect } = await render();
    await act(async () => {
      find("pay-button-barion").props.onPress();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/pay", expect.objectContaining({ body: JSON.stringify({ token: TOKEN, provider: "barion" }) }));
    expect(redirect).toHaveBeenCalledWith("https://secure.test.barion.com/Pay?id=p");
  });

  it("passes the Barion return flag to the API so it re-checks the payment", async () => {
    mockParams = { token: TOKEN, result: "barion" };
    fetchMock.mockImplementationOnce(() => respond(200, { invoice: { ...view, state: "paid", amountDue: 0 } }));
    const { has } = await render();
    expect(fetchMock).toHaveBeenCalledWith(`/api/pay?token=${TOKEN}&result=barion`);
    expect(has("pay-success")).toBe(true);
  });

  it("shows an error when checkout cannot start", async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { invoice: view })).mockImplementationOnce(() => respond(409, { code: "notPayable" }));
    const { find, has, redirect } = await render();
    await act(async () => {
      find("pay-button").props.onPress();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(has("pay-error")).toBe(true);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("shows paid, success-return and unavailable states without a pay button", async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { invoice: { ...view, state: "paid", amountDue: 0 } }));
    let r = await render();
    expect(r.has("pay-success")).toBe(true);
    expect(r.has("pay-button")).toBe(false);

    mockParams = { token: TOKEN, result: "success" };
    fetchMock.mockImplementationOnce(() => respond(200, { invoice: view }));
    r = await render();
    expect(r.has("pay-success")).toBe(true);
    expect(r.has("pay-button")).toBe(false);

    mockParams = { token: TOKEN };
    fetchMock.mockImplementationOnce(() => respond(200, { invoice: { ...view, state: "unavailable", reason: "providerUnavailable" } }));
    r = await render();
    expect(r.has("pay-unavailable")).toBe(true);
  });

  it("says the link is invalid on 404 or without a token", async () => {
    fetchMock.mockImplementationOnce(() => respond(404, { code: "notFound" }));
    expect((await render()).has("pay-not-found")).toBe(true);
    mockParams = {};
    expect((await render()).has("pay-not-found")).toBe(true);
  });
});
