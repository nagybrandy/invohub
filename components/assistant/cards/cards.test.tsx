import TestRenderer, { act } from "react-test-renderer";
import { ChoiceCard } from "@/components/assistant/cards/ChoiceCard";
import { InvoiceDraftCard } from "@/components/assistant/cards/InvoiceDraftCard";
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
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));

function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  return r;
}
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });

describe("ChoiceCard", () => {
  const options = [
    { id: "n1", label: "Nagy Péter EV", detail: "Győr" },
    { id: "n2", label: "Nagy és Társa Bt.", detail: "Pécs" },
  ];

  it("lists every option and reports the one pressed (by id)", () => {
    const onChoose = jest.fn();
    const r = render(<ChoiceCard kind="partner" options={options} onChoose={onChoose} />);
    expect(JSON.stringify(r.toJSON())).toContain("Nagy és Társa Bt.");
    act(() => byId(r, "assistant-choice-n2")[0].props.onPress());
    expect(onChoose).toHaveBeenCalledWith(options[1]);
  });

  it("is disabled once an answer is on the way", () => {
    const onChoose = jest.fn();
    const r = render(<ChoiceCard kind="product" options={options} onChoose={onChoose} disabled />);
    act(() => byId(r, "assistant-choice-n1")[0].props.onPress?.());
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("option rows are at least 52 px (56 on phones), a labelled group of plain buttons (F2)", () => {
    const r = render(<ChoiceCard kind="partner" options={options} onChoose={jest.fn()} />);
    const row = byId(r, "assistant-choice-n1")[0];
    expect(row.props.className).toContain("min-h-[52px]");
    expect(row.props.className).toContain("phone:min-h-[56px]");
    expect(row.props.accessibilityRole).toBe("button");
    const group = byId(r, "assistant-choice-partner")[0];
    expect(group.props.accessibilityLabel).toBe("assistant.choice.partner");
    expect(group.props.accessibilityRole).not.toBe("radiogroup");
  });

  it("shows which option was chosen: selected + disabled, the others dimmed and inert (F15)", () => {
    const onChoose = jest.fn();
    const r = render(<ChoiceCard kind="partner" options={options} onChoose={onChoose} chosenId="n2" />);
    const chosen = byId(r, "assistant-choice-n2")[0];
    const other = byId(r, "assistant-choice-n1")[0];
    expect(chosen.props.accessibilityState).toMatchObject({ selected: true, disabled: true });
    expect(chosen.props.className).toContain("border-primary");
    expect(other.props.className).toContain("opacity-50");
    act(() => other.props.onPress?.());
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe("InvoiceDraftCard", () => {
  const card = {
    type: "draft" as const,
    id: "inv-1",
    documentType: "invoice" as const,
    clientName: "DigitalConto Kft.",
    currency: "HUF" as const,
    gross: 63500,
    dueDate: "2026-12-12",
    lineCount: 1,
  };

  it("shows partner, total and the formatted due date, and opens the draft in the composer", () => {
    const onOpen = jest.fn();
    const r = render(<InvoiceDraftCard card={card} onOpen={onOpen} />);
    const text = JSON.stringify(r.toJSON());
    expect(text).toContain("DigitalConto Kft.");
    expect(text).toContain(formatDateOnly("2026-12-12"));
    expect(text).not.toContain("2026-12-12");
    act(() => byId(r, "assistant-draft-open")[0].props.onPress());
    expect(onOpen).toHaveBeenCalledWith("inv-1");
  });

  it("offers no issue/send action, only a secondary, 40 px 'open' button (F2)", () => {
    const r = render(<InvoiceDraftCard card={card} onOpen={jest.fn()} />);
    const open = byId(r, "assistant-draft-open")[0];
    expect(open.props.variant).toBe("secondary");
    expect(open.props.size).toBe("md");
    expect(open.props.className).toContain("phone:h-11");
    expect(JSON.stringify(r.toJSON())).not.toMatch(/finalize|issue|send/i);
  });
});
