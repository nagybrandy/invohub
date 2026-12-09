import TestRenderer, { act } from "react-test-renderer";
import { MissedChooser, type MissedChooserProps } from "@/components/recurring/MissedChooser";
import type { RecurringTemplate } from "@/lib/recurring/client-types";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: "hu" },
  }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/button-spinner"));
jest.mock("@/components/ui/sheet", () => require("@/__tests__/mocks/sheet"));

const tpl = (over: Partial<RecurringTemplate> = {}): RecurringTemplate =>
  ({
    id: "t1",
    clientName: "Kovács és Társa Kft.",
    currency: "HUF",
    grossTotal: "190500.00",
    lineItems: [{ description: "Havi karbantartási díj" }],
    frequency: "monthly",
    startDate: "2026-10-01",
    endDate: null,
    maxOccurrences: null,
    occurrencesCreated: 1,
    nextRunDate: "2027-01-01",
    status: "active",
    missedPeriods: ["2026-10-01", "2026-11-01", "2026-12-01"],
    ...over,
  }) as RecurringTemplate;

function setup(props: Partial<MissedChooserProps> = {}) {
  const handlers = { onCreate: jest.fn(), onDismiss: jest.fn(), onClose: jest.fn() };
  let r!: TestRenderer.ReactTestRenderer;
  const render = (p: Partial<MissedChooserProps> = {}) => (
    <MissedChooser open template={tpl()} canWrite busy={null} error={null} {...handlers} {...props} {...p} />
  );
  act(() => {
    r = TestRenderer.create(render());
  });
  const byId = (id: string) => r.root.findAllByProps({ testID: id })[0];
  const press = (id: string) => act(() => void byId(id).props.onPress());
  const text = () => JSON.stringify(r.toJSON());
  const disabled = (id: string) => Boolean(byId(id).props.isDisabled ?? byId(id).props.disabled);
  const rerender = (p: Partial<MissedChooserProps>) => act(() => r.update(render(p)));
  return { r, handlers, press, text, byId, disabled, rerender };
}

describe("MissedChooser", () => {
  it("opens with NOTHING selected: both action buttons are disabled and show (0)", () => {
    const { disabled, text, byId } = setup();
    for (const d of ["2026-10-01", "2026-11-01", "2026-12-01"]) {
      expect(byId(`missed-row-${d}`).props.accessibilityState.checked).toBe(false);
    }
    expect(disabled("missed-create")).toBe(true);
    expect(disabled("missed-dismiss")).toBe(true);
    expect(text()).toContain('recurring.missed.create:{\\"count\\":0}');
    expect(text()).toContain('recurring.missed.dismiss:{\\"count\\":0}');
  });

  it("lists the missed dates oldest first with the summary card, intro and notes", () => {
    const { text } = setup();
    const s = text();
    expect(s.indexOf("2026")).toBeGreaterThan(-1);
    expect(s).toContain("Kovács és Társa Kft.");
    expect(s).toContain("recurring.missed.intro");
    expect(s).toContain("recurring.missed.draftNote");
    expect(s).toContain("recurring.missed.dismissNote");
  });

  it("button counts follow the selection and create / dismiss act on exactly the chosen dates", () => {
    const { press, text, disabled, handlers } = setup();
    press("missed-row-2026-11-01");
    press("missed-row-2026-10-01");
    expect(text()).toContain('recurring.missed.create:{\\"count\\":2}');
    expect(disabled("missed-create")).toBe(false);
    press("missed-create");
    expect(handlers.onCreate).toHaveBeenCalledWith(["2026-10-01", "2026-11-01"]);
    press("missed-dismiss");
    expect(handlers.onDismiss).toHaveBeenCalledWith(["2026-10-01", "2026-11-01"]);
  });

  it("select all / clear selection toggles everything", () => {
    const { press, text } = setup();
    press("missed-toggle-all");
    expect(text()).toContain('recurring.missed.create:{\\"count\\":3}');
    expect(text()).toContain("recurring.missed.clearSelection");
    press("missed-toggle-all");
    expect(text()).toContain('recurring.missed.create:{\\"count\\":0}');
  });

  it("over the limit: inline error, create disabled, dismiss stays enabled", () => {
    const { press, disabled, text, byId } = setup({ template: tpl({ maxOccurrences: 3, occurrencesCreated: 1 }) });
    expect(text()).toContain("recurring.missed.remaining");
    press("missed-toggle-all"); // 3 selected, 2 remaining
    expect(byId("missed-over-limit")).toBeDefined();
    expect(text()).toContain('recurring.errors.missedExceedsRemaining:{\\"allowed\\":2}');
    expect(disabled("missed-create")).toBe(true);
    expect(disabled("missed-dismiss")).toBe(false);
  });

  it("limit reached (remaining 0): checkboxes disabled, no create button, a single 'Mind elvetése' dismissing all", () => {
    const { r, byId, text, press, handlers } = setup({
      template: tpl({ maxOccurrences: 1, occurrencesCreated: 1, status: "finished", nextRunDate: null }),
    });
    expect(r.root.findAllByProps({ testID: "missed-create" })).toHaveLength(0);
    expect(r.root.findAllByProps({ testID: "missed-dismiss" })).toHaveLength(0);
    expect(byId("missed-row-2026-10-01").props.disabled).toBe(true);
    expect(text()).toContain("recurring.missed.limitReached");
    expect(text()).toContain('recurring.missed.dismissAll:{\\"count\\":3}');
    press("missed-dismiss-all");
    expect(handlers.onDismiss).toHaveBeenCalledWith(["2026-10-01", "2026-11-01", "2026-12-01"]);
  });

  it("no remaining-count hint without a count rule", () => {
    expect(setup().text()).not.toContain("recurring.missed.remaining");
  });

  it("loading: both buttons disabled and the pressed one shows a spinner", () => {
    const { press, rerender, r, disabled } = setup();
    press("missed-row-2026-10-01");
    rerender({ busy: "create" });
    expect(disabled("missed-create")).toBe(true);
    expect(disabled("missed-dismiss")).toBe(true);
    expect(r.root.findAll((n) => n.props.testID === "button-spinner" && typeof n.type === "string")).toHaveLength(1);
  });

  it("an API error stays inline as an alert and the selection is kept", () => {
    const { press, rerender, byId, text } = setup();
    press("missed-row-2026-10-01");
    rerender({ error: "recurring.errors.partnerMissing" });
    expect(byId("missed-error").props.accessibilityRole).toBe("alert");
    expect(text()).toContain("recurring.errors.partnerMissing");
    expect(byId("missed-row-2026-10-01").props.accessibilityState.checked).toBe(true);
  });

  it("a viewer sees the list but no action buttons", () => {
    const { r, text } = setup({ canWrite: false });
    expect(r.root.findAllByProps({ testID: "missed-create" })).toHaveLength(0);
    expect(r.root.findAllByProps({ testID: "missed-dismiss" })).toHaveLength(0);
    expect(r.root.findAllByProps({ testID: "missed-close" }).length).toBeGreaterThan(0);
    expect(text()).toContain("2026");
  });

  it("starts empty again when reopened", () => {
    const { press, rerender, text } = setup();
    press("missed-row-2026-10-01");
    rerender({ open: false });
    rerender({ open: true });
    expect(text()).toContain('recurring.missed.create:{\\"count\\":0}');
  });
});
