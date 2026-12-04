import TestRenderer, { act } from "react-test-renderer";
import { ConfirmCard } from "@/components/assistant/cards/ConfirmCard";
import type { ConfirmCardData } from "@/lib/assistant/cards";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));

const card = (over: Partial<ConfirmCardData> = {}, summary: Partial<ConfirmCardData["summary"]> = {}): ConfirmCardData => ({
  type: "confirm",
  pendingId: "p1",
  action: "issue",
  expiresAt: "2026-12-04T10:10:00.000Z",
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

function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  return r;
}
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const text = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

describe("ConfirmCard", () => {
  it("summarises exactly what will happen: partner, total, due date and the NAV mode", () => {
    const r = render(<ConfirmCard card={card()} status="idle" onConfirm={jest.fn()} onCancel={jest.fn()} />);
    const t = text(r);
    expect(t).toContain("DigitalConto Kft.");
    expect(t).toContain("2026-12-12");
    expect(t).toContain("assistant.confirm.nav.submit");
    expect(t).toContain("demo");
    expect(t).toContain("assistant.confirm.title.issue");
  });

  it("states when nothing goes to NAV", () => {
    const r = render(<ConfirmCard card={card({ action: "send" }, { willSubmitToNav: false, recipients: ["a@b.hu"] })} status="idle" onConfirm={jest.fn()} onCancel={jest.fn()} />);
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

  it("labels the primary action per tool and uses the danger style for storno", () => {
    for (const [action, label] of [["issue", "issue"], ["send", "send"], ["storno", "storno"], ["paid", "paid"], ["receipt", "receipt"]] as const) {
      const r = render(<ConfirmCard card={card({ action })} status="idle" onConfirm={jest.fn()} onCancel={jest.fn()} />);
      expect(byId(r, "assistant-confirm-primary")[0].props.accessibilityLabel).toBe(`assistant.confirm.primary.${label}`);
      expect(byId(r, "assistant-confirm-primary")[0].props.variant).toBe(action === "storno" ? "dangerSolid" : "primary");
    }
  });

  it("does not fire twice while busy", () => {
    const onConfirm = jest.fn();
    const r = render(<ConfirmCard card={card()} status="busy" onConfirm={onConfirm} onCancel={jest.fn()} />);
    act(() => byId(r, "assistant-confirm-primary")[0].props.onPress?.());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("after success shows the result and no buttons; after an error shows the translated reason", () => {
    const done = render(
      <ConfirmCard card={card()} status="done" result={{ invoiceNumber: "2026-7", nav: "submitted" }} onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(text(done)).toContain("2026-7");
    expect(byId(done, "assistant-confirm-primary")).toHaveLength(0);

    const failed = render(<ConfirmCard card={card()} status="error" errorCode="changed_since" onConfirm={jest.fn()} onCancel={jest.fn()} />);
    expect(text(failed)).toContain("assistant.confirm.errors.changed_since");
    expect(byId(failed, "assistant-confirm-primary")).toHaveLength(0);
  });
});
