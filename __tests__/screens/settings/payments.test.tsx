// __tests__/screens/settings/payments.test.tsx
// Settings > Online fizetés: state sentence, connect button, switch, read-only.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("expo-router", () => ({ router: { setParams: jest.fn() }, useLocalSearchParams: () => ({}) }));

const mockConnect = jest.fn();
const mockSetEnabled = jest.fn();
let mockState: Record<string, unknown>;
jest.mock("@/hooks/useOnlinePayment", () => ({ useOnlinePayment: () => mockState }));

import PaymentsSettingsScreen from "@/app/(app)/settings/payments";
import { onlinePaymentStateKey } from "@/lib/payments/online/status-key";

const base = { configured: true, connected: false, chargesEnabled: false, detailsSubmitted: false, enabled: false, active: false };

function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<PaymentsSettingsScreen />);
  });
  const all = (id: string) => tree.root.findAll((n) => n.props?.testID === id && typeof n.type !== "string");
  return { all, has: (id: string) => all(id).length > 0 };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockState = { status: base, canManage: true, loading: false, error: false, pending: null, refetch: jest.fn(), connect: mockConnect, setEnabled: mockSetEnabled };
});

describe("onlinePaymentStateKey", () => {
  it("walks not configured -> not connected -> pending -> active/off", () => {
    expect(onlinePaymentStateKey({ ...base, configured: false })).toBe("onlinePayment.settings.notConfigured");
    expect(onlinePaymentStateKey(base)).toBe("onlinePayment.settings.notConnected");
    expect(onlinePaymentStateKey({ ...base, connected: true })).toBe("onlinePayment.settings.pending");
    expect(onlinePaymentStateKey({ ...base, connected: true, chargesEnabled: true, enabled: true })).toBe("onlinePayment.settings.active");
    expect(onlinePaymentStateKey({ ...base, connected: true, chargesEnabled: true, enabled: false })).toBe("onlinePayment.settings.off");
  });
});

describe("PaymentsSettingsScreen", () => {
  it("offers Connect Stripe to a manager and starts onboarding", () => {
    const { all, has } = render();
    expect(has("payments-enabled")).toBe(false);
    act(() => all("payments-connect")[0].props.onPress());
    expect(mockConnect).toHaveBeenCalled();
  });

  it("hides the connect button from non-managers and when not configured", () => {
    mockState.canManage = false;
    expect(render().has("payments-connect")).toBe(false);
    mockState = { ...mockState, canManage: true, status: { ...base, configured: false } };
    expect(render().has("payments-connect")).toBe(false);
  });

  it("shows the on/off switch once Stripe can take charges", () => {
    mockState.status = { ...base, connected: true, chargesEnabled: true, enabled: true, active: true };
    const { all, has } = render();
    expect(has("payments-connect")).toBe(false);
    act(() => all("payments-enabled")[0].props.onValueChange(false));
    expect(mockSetEnabled).toHaveBeenCalledWith(false);
  });
});
