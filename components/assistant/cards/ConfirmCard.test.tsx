import TestRenderer, { act } from "react-test-renderer";
import { ConfirmCard } from "@/components/assistant/cards/ConfirmCard";
import type { ConfirmCardData } from "@/lib/assistant/cards";
import { formatDateOnly } from "@/lib/dates/format";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#1", muted: "#2", destructive: "#3", ok: "#4", warn: "#5" }),
}));
const mockFocus = jest.fn();
jest.mock("@/lib/ui/focus-element", () => ({ focusElement: (...a: unknown[]) => mockFocus(...a) }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));

const FUTURE = new Date(Date.now() + 10 * 60_000).toISOString();

const card = (over: Partial<ConfirmCardData> = {}, summary: Partial<ConfirmCardData["summary"]> = {}): ConfirmCardData => ({
  type: "confirm",
  pendingId: "p1",
  action: "issue",
  expiresAt: FUTURE,
  summary: {
    clientName: "DigitalConto Kft.",
    gross: 63500,
    currency: "HUF",
    dueDate: "2026-12-12",
    willSubmitToNav: true,
    navMode: "demo",
    ...summary,
  },
  ...over,
});

const mounted: TestRenderer.ReactTestRenderer[] = [];
function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  mounted.push(r);
  return r;
}
// The card's expiry timer must not outlive the test.
afterEach(() => {
  act(() => {
    while (mounted.length) mounted.pop()!.unmount();
  });
});
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const text = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());
const idle = (c: ConfirmCardData) => <ConfirmCard card={c} status="idle" onConfirm={jest.fn()} onCancel={jest.fn()} />;

describe("ConfirmCard", () => {
  beforeEach(() => mockFocus.mockClear());

  it("shows every executed field: payment date, method and receipt lines", () => {
    const t = text(
      render(
        idle(
          card(
            { action: "receipt" },
            {
              paidAt: "2026-12-01",
              paymentMethod: "cash",
              lines: [{ description: "Konzultáció", quantity: 2, unitPrice: 10000, vatRate: 27 }],
            },
          ),
        ),
      ),
    );
    expect(t).toContain(formatDateOnly("2026-12-01"));
    expect(t).toContain("assistant.confirm.method.cash");
    expect(t).toContain("Konzultáció");
    expect(t).toContain("27");
  });

  it("summarises what will happen: partner, total, formatted due date and the translated NAV mode", () => {
    const t = text(render(idle(card())));
    expect(t).toContain("DigitalConto Kft.");
    expect(t).toContain(formatDateOnly("2026-12-12"));
    expect(t).not.toContain("2026-12-12");
    expect(t).toContain("assistant.confirm.nav.submit");
    expect(t).toContain("assistant.confirm.navMode.demo");
    expect(t).toContain("assistant.confirm.title.issue");
    expect(t).toContain("assistant.confirm.expires");
  });

  it("states when nothing goes to NAV", () => {
    const r = render(idle(card({ action: "send" }, { willSubmitToNav: false, recipients: ["a@b.hu"] })));
    expect(text(r)).toContain("assistant.confirm.nav.none");
    expect(text(r)).toContain("a@b.hu");
  });

  it("the primary button confirms by pending id; the cancel button cancels", () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const r = render(<ConfirmCard card={card()} status="idle" onConfirm={onConfirm} onCancel={onCancel} />);
    act(() => byId(r, "assistant-confirm-primary")[0].props.onPress());
    expect(onConfirm).toHaveBeenCalledWith("p1");
    act(() => byId(r, "assistant-confirm-cancel")[0].props.onPress());
    expect(onCancel).toHaveBeenCalledWith("p1");
  });

  it("labels the primary action per tool; only storno uses the danger style", () => {
    for (const action of ["issue", "send", "storno", "paid", "receipt"] as const) {
      const r = render(idle(card({ action })));
      expect(byId(r, "assistant-confirm-primary")[0].props.accessibilityLabel).toBe(`assistant.confirm.primary.${action}`);
      expect(byId(r, "assistant-confirm-primary")[0].props.variant).toBe(action === "storno" ? "dangerSolid" : "primary");
    }
  });

  it("storno is the red card: danger border and the irreversible notice (F5)", () => {
    const r = render(idle(card({ action: "storno" })));
    expect(byId(r, "assistant-confirm-card-p1")[0].props.className).toContain("border-err-line");
    expect(text(r)).toContain("assistant.confirm.stornoWarning");
    const plain = render(idle(card({ action: "issue" })));
    expect(byId(plain, "assistant-confirm-card-p1")[0].props.className).not.toContain("border-err-line");
    expect(text(plain)).not.toContain("assistant.confirm.stornoWarning");
  });

  it("buttons are size md (40) and 44 px on phones, stacked on phones (F2)", () => {
    const r = render(idle(card()));
    const primary = byId(r, "assistant-confirm-primary")[0];
    const cancel = byId(r, "assistant-confirm-cancel")[0];
    for (const b of [primary, cancel]) {
      expect(b.props.size).toBe("md");
      expect(b.props.className).toContain("phone:h-11");
      expect(b.props.className).toContain("phone:w-full");
    }
    expect(byId(r, "assistant-confirm-buttons")[0].props.className).toContain("phone:flex-col");
  });

  it("gives the primary button a hint with partner and amount (F19)", () => {
    const r = render(idle(card()));
    expect(byId(r, "assistant-confirm-primary")[0].props.accessibilityHint).toContain("assistant.confirm.a11yHint");
    expect(byId(r, "assistant-confirm-primary")[0].props.accessibilityHint).toContain("DigitalConto Kft.");
  });

  it("does not fire twice while busy", () => {
    const onConfirm = jest.fn();
    const r = render(<ConfirmCard card={card()} status="busy" onConfirm={onConfirm} onCancel={jest.fn()} />);
    act(() => byId(r, "assistant-confirm-primary")[0].props.onPress?.());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(byId(r, "assistant-confirm-card-p1")[0].props.accessibilityState).toMatchObject({ busy: true });
  });

  it("after success: result notice with a polite live region that takes focus, no buttons (F3)", () => {
    const done = render(
      <ConfirmCard card={card()} status="done" result={{ invoiceNumber: "2026-7", nav: "submitted" }} onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(text(done)).toContain("2026-7");
    expect(byId(done, "assistant-confirm-primary")).toHaveLength(0);
    expect(byId(done, "assistant-confirm-done")[0].props.accessibilityLiveRegion).toBe("polite");
    expect(mockFocus).toHaveBeenCalled();
  });

  it("an error is an alert that takes focus, with the translated reason", () => {
    const failed = render(<ConfirmCard card={card()} status="error" errorCode="changed_since" onConfirm={jest.fn()} onCancel={jest.fn()} />);
    expect(text(failed)).toContain("assistant.confirm.errors.changed_since");
    expect(byId(failed, "assistant-confirm-error")[0].props.accessibilityRole).toBe("alert");
    expect(byId(failed, "assistant-confirm-primary")).toHaveLength(0);
    expect(mockFocus).toHaveBeenCalled();
  });

  it("cancelled shows a neutral notice and no buttons", () => {
    const r = render(<ConfirmCard card={card()} status="cancelled" onConfirm={jest.fn()} onCancel={jest.fn()} />);
    expect(text(r)).toContain("assistant.confirm.cancelled");
    expect(byId(r, "assistant-confirm-primary")).toHaveLength(0);
  });

  describe("client-side expiry (F13)", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("flips an idle card to the expired error when expiresAt passes", () => {
      const soon = new Date(Date.now() + 5_000).toISOString();
      const r = render(idle(card({ expiresAt: soon })));
      expect(byId(r, "assistant-confirm-primary").length).toBeGreaterThan(0);
      act(() => {
        jest.advanceTimersByTime(6_000);
      });
      expect(byId(r, "assistant-confirm-primary")).toHaveLength(0);
      expect(text(r)).toContain("assistant.confirm.errors.expired");
    });
  });
});
