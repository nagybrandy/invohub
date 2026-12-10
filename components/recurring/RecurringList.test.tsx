import TestRenderer, { act } from "react-test-renderer";
import { RecurringList, type RecurringListProps } from "@/components/recurring/RecurringList";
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
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#666", primary: "#36c", destructive: "#d00", ok: "#0a0", warn: "#a60" }) }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/button-spinner"));

const tpl = (over: Partial<RecurringTemplate> = {}): RecurringTemplate =>
  ({
    id: "t1",
    clientName: "Kovács és Társa Kft.",
    currency: "HUF",
    grossTotal: "190500.00",
    lineItems: [{ description: "Havi karbantartási díj" }],
    frequency: "monthly",
    startDate: "2026-12-31",
    endDate: null,
    maxOccurrences: null,
    occurrencesCreated: 0,
    nextRunDate: "2026-12-31",
    status: "active",
    pausedReason: null,
    missedPeriods: [],
    ...over,
  }) as RecurringTemplate;

function setup(props: Partial<RecurringListProps> = {}) {
  const handlers = {
    onPause: jest.fn(),
    onResume: jest.fn(),
    onEdit: jest.fn(),
    onDelete: jest.fn(),
    onOpenMissed: jest.fn(),
    onOpenInvoices: jest.fn(),
  };
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<RecurringList templates={[tpl()]} loading={false} canWrite today="2026-12-06" {...handlers} {...props} />);
  });
  const ids = () => r.root.findAll((n) => typeof n.props.testID === "string" && typeof n.type === "string").map((n) => n.props.testID as string);
  const press = (id: string) => act(() => void r.root.findAllByProps({ testID: id })[0].props.onPress());
  const text = () => JSON.stringify(r.toJSON());
  return { r, handlers, ids, press, text };
}

describe("RecurringList", () => {
  it("renders a row per template with partner, first line, schedule, next run, gross and status", () => {
    const { text } = setup();
    const s = text();
    expect(s).toContain("Kovács és Társa Kft.");
    expect(s).toContain("Havi karbantartási díj");
    expect(s).toContain("recurring.frequency.monthly");
    expect(s).toContain("recurring.cadence.monthly");
    expect(s).toContain('recurring.inDays:{\\"count\\":25}');
    expect(s).toContain("190");
    expect(s).toContain("recurring.status.active");
  });

  it("empty state is an early return with a link to the invoices", () => {
    const { ids, press, handlers } = setup({ templates: [] });
    expect(ids()).toContain("recurring-empty");
    expect(ids()).not.toContain("data-table");
    press("recurring-empty-open-invoices");
    expect(handlers.onOpenInvoices).toHaveBeenCalled();
  });

  it("loading shows a skeleton, not the empty state", () => {
    const { ids } = setup({ templates: [], loading: true });
    expect(ids()).not.toContain("recurring-empty");
    expect(ids()).toContain("state-view-skeleton");
  });

  it("active: pause / edit / delete; paused: resume / edit / delete; finished: delete only", () => {
    const active = setup({ templates: [tpl()] });
    expect(active.ids()).toEqual(expect.arrayContaining(["row-pause-t1", "row-edit-t1", "row-delete-t1"]));
    expect(active.ids()).not.toContain("row-resume-t1");
    const paused = setup({ templates: [tpl({ status: "paused", pausedReason: "user" })] });
    expect(paused.ids()).toEqual(expect.arrayContaining(["row-resume-t1", "row-edit-t1", "row-delete-t1"]));
    expect(paused.ids()).not.toContain("row-pause-t1");
    const finished = setup({ templates: [tpl({ status: "finished", nextRunDate: null, maxOccurrences: 12, occurrencesCreated: 12 })] });
    expect(finished.ids()).toContain("row-delete-t1");
    expect(finished.ids()).not.toContain("row-edit-t1");
    expect(finished.text()).toContain('recurring.runsDone:{\\"created\\":12,\\"max\\":12}');
  });

  it("row actions call the handlers with the template", () => {
    const { press, handlers } = setup();
    press("row-pause-t1");
    press("row-edit-t1");
    press("row-delete-t1");
    expect(handlers.onPause).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }));
    expect(handlers.onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }));
    expect(handlers.onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }));
  });

  it("paused for a deleted partner explains why", () => {
    const { text } = setup({ templates: [tpl({ status: "paused", pausedReason: "partner_missing" })] });
    expect(text()).toContain("recurring.pausedPartnerMissing");
  });

  it("the missed badge shows only when there are missed periods, and opens the chooser", () => {
    const none = setup();
    expect(none.ids().some((i) => i.includes("missed"))).toBe(false);
    const some = setup({ templates: [tpl({ missedPeriods: ["2026-10-31", "2026-11-30"] })] });
    expect(some.text()).toContain('recurring.missed.badge:{\\"count\\":2}');
    some.press("row-missed-t1");
    expect(some.handlers.onOpenMissed).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }));
    some.press("card-missed-t1");
    expect(some.handlers.onOpenMissed).toHaveBeenCalledTimes(2);
  });

  it("a viewer sees no row actions but still sees the missed badge", () => {
    const { ids } = setup({ canWrite: false, templates: [tpl({ missedPeriods: ["2026-10-31"] })] });
    expect(ids().some((i) => /-(pause|resume|edit|delete)-/.test(i))).toBe(false);
    expect(ids()).toContain("row-missed-t1");
  });
});
