import TestRenderer, { act } from "react-test-renderer";
import { ApiError } from "@/lib/api/client";
import type { RecurringTemplate } from "@/lib/recurring/client-types";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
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
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/button-spinner"));
jest.mock("@/components/layout/ScreenLayout", () => ({
  ScreenLayout: ({ header, children }: any) => {
    const { View } = require("react-native");
    return require("react").createElement(View, null, header, children);
  },
}));
jest.mock("@/components/layout/PageHeader", () => ({
  PageHeader: ({ title, meta }: any) => {
    const { View, Text } = require("react-native");
    const h = require("react").createElement;
    return h(View, { testID: "page-header" }, h(Text, null, title), meta);
  },
}));
const mockList = jest.fn();
jest.mock("@/components/recurring/RecurringList", () => ({
  RecurringList: (props: any) => {
    mockList(props);
    return null;
  },
}));
const mockChooser = jest.fn();
jest.mock("@/components/recurring/MissedChooser", () => ({
  MissedChooser: (props: any) => {
    mockChooser(props);
    return null;
  },
}));
jest.mock("@/components/recurring/RecurringSheet", () => ({ RecurringSheet: () => null }));
const mockConfirm = jest.fn();
jest.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: (props: any) => {
    mockConfirm(props);
    return null;
  },
}));

let mockRole = "owner";
jest.mock("@/hooks/useWorkspaces", () => ({ useWorkspaces: () => ({ role: mockRole }) }));
let mockMissedParam: string | undefined;
jest.mock("@/lib/routing/route-param", () => ({ useRouteParam: () => mockMissedParam }));

const mockHook = {
  templates: [] as RecurringTemplate[],
  loading: false,
  error: false,
  refresh: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  remove: jest.fn(),
  createMissed: jest.fn(),
  dismissMissed: jest.fn(),
};
jest.mock("@/hooks/useRecurringInvoices", () => ({ useRecurringInvoices: () => mockHook }));

import { RecurringScreen } from "@/components/recurring/RecurringScreen";

const tpl = (over: Partial<RecurringTemplate> = {}): RecurringTemplate =>
  ({ id: "t1", clientName: "Acme", status: "active", missedPeriods: [], maxOccurrences: null, occurrencesCreated: 0, ...over }) as RecurringTemplate;

const lastProps = (m: jest.Mock) => m.mock.calls[m.mock.calls.length - 1][0];

function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<RecurringScreen />);
  });
  return tree;
}
const has = (tree: TestRenderer.ReactTestRenderer, id: string) => tree.root.findAll((n) => n.props.testID === id).length > 0;

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = "owner";
  mockMissedParam = undefined;
  mockHook.templates = [];
  mockHook.loading = false;
  mockHook.error = false;
});

describe("RecurringScreen", () => {
  it("shows the hint and no missed banner when nothing was missed", () => {
    mockHook.templates = [tpl()];
    const tree = render();
    expect(has(tree, "recurring-hint")).toBe(true);
    expect(has(tree, "recurring-missed-banner")).toBe(false);
    expect(has(tree, "recurring-active-count")).toBe(true);
  });

  it("the list banner opens the chooser of the first template with missed runs", () => {
    mockHook.templates = [tpl({ id: "a" }), tpl({ id: "b", missedPeriods: ["2026-10-31"] })];
    const tree = render();
    expect(has(tree, "recurring-missed-banner")).toBe(true);
    const action = tree.root.find((n) => n.props.testID === "recurring-missed-banner-action" && n.props.onPress);
    act(() => action.props.onPress());
    expect(lastProps(mockChooser).open).toBe(true);
    expect(lastProps(mockChooser).template.id).toBe("b");
  });

  it("?missed=<id> opens that template's chooser", () => {
    mockMissedParam = "b";
    mockHook.templates = [tpl({ id: "b", missedPeriods: ["2026-10-31"] })];
    render();
    expect(lastProps(mockChooser).open).toBe(true);
  });

  it("ignores ?missed for an unknown id or a template with nothing missed", () => {
    mockMissedParam = "zzz";
    mockHook.templates = [tpl({ id: "a" })];
    render();
    expect(lastProps(mockChooser).open).toBe(false);
    mockMissedParam = "a";
    render();
    expect(lastProps(mockChooser).open).toBe(false);
  });

  it("creating drafts shows the result banner and a single draft opens its editor", async () => {
    mockHook.templates = [tpl({ id: "b", missedPeriods: ["2026-10-31"] })];
    mockHook.createMissed.mockResolvedValue({ created: [{ periodDate: "2026-10-31", invoiceId: "inv9" }], dismissed: [], alreadyHandled: [] });
    const tree = render();
    act(() => lastProps(mockList).onOpenMissed(mockHook.templates[0]));
    await act(async () => lastProps(mockChooser).onCreate(["2026-10-31"]));
    expect(mockHook.createMissed).toHaveBeenCalledWith("b", ["2026-10-31"]);
    expect(lastProps(mockChooser).open).toBe(false);
    expect(has(tree, "recurring-result")).toBe(true);
    const open = tree.root.find((n) => n.props.testID === "recurring-open-drafts" && n.props.onPress);
    act(() => open.props.onPress());
    expect(mockPush).toHaveBeenCalledWith("/invoices/inv9/edit");
  });

  it("several drafts go to the drafts list", async () => {
    mockHook.templates = [tpl({ id: "b", missedPeriods: ["2026-09-30", "2026-10-31"] })];
    mockHook.createMissed.mockResolvedValue({
      created: [
        { periodDate: "2026-09-30", invoiceId: "i1" },
        { periodDate: "2026-10-31", invoiceId: "i2" },
      ],
      dismissed: [],
      alreadyHandled: [],
    });
    const tree = render();
    act(() => lastProps(mockList).onOpenMissed(mockHook.templates[0]));
    await act(async () => lastProps(mockChooser).onCreate(["2026-09-30", "2026-10-31"]));
    const open = tree.root.find((n) => n.props.testID === "recurring-open-drafts" && n.props.onPress);
    act(() => open.props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/invoices", params: { status: "draft" } });
  });

  it("a failed create keeps the chooser open with the mapped message, including `allowed`", async () => {
    mockHook.templates = [tpl({ id: "b", missedPeriods: ["2026-10-31"] })];
    mockHook.createMissed.mockRejectedValue(new ApiError("x", 422, "missed_exceeds_remaining", { allowed: 2 }));
    render();
    act(() => lastProps(mockList).onOpenMissed(mockHook.templates[0]));
    await act(async () => lastProps(mockChooser).onCreate(["2026-10-31"]));
    expect(lastProps(mockChooser).open).toBe(true);
    expect(lastProps(mockChooser).error).toContain("recurring.errors.missedExceedsRemaining");
    expect(lastProps(mockChooser).error).toContain('"allowed":2');
  });

  it("dismissing reports the dismissed count without a drafts button", async () => {
    mockHook.templates = [tpl({ id: "b", missedPeriods: ["2026-10-31"] })];
    mockHook.dismissMissed.mockResolvedValue({ created: [], dismissed: ["2026-10-31"], alreadyHandled: [] });
    const tree = render();
    act(() => lastProps(mockList).onOpenMissed(mockHook.templates[0]));
    await act(async () => lastProps(mockChooser).onDismiss(["2026-10-31"]));
    expect(has(tree, "recurring-result")).toBe(true);
    expect(tree.root.findAll((n) => n.props.testID === "recurring-open-drafts")).toHaveLength(0);
  });

  it("pause and resume call the hook; delete asks first", async () => {
    mockHook.templates = [tpl()];
    mockHook.pause.mockResolvedValue(undefined);
    mockHook.remove.mockResolvedValue(undefined);
    render();
    await act(async () => lastProps(mockList).onPause(mockHook.templates[0]));
    expect(mockHook.pause).toHaveBeenCalledWith("t1");
    act(() => lastProps(mockList).onDelete(mockHook.templates[0]));
    expect(lastProps(mockConfirm).open).toBe(true);
    expect(mockHook.remove).not.toHaveBeenCalled();
    await act(async () => lastProps(mockConfirm).onConfirm());
    expect(mockHook.remove).toHaveBeenCalledWith("t1");
  });

  it("viewers get a read-only list and chooser", () => {
    mockRole = "viewer";
    mockHook.templates = [tpl({ missedPeriods: ["2026-10-31"] })];
    render();
    expect(lastProps(mockList).canWrite).toBe(false);
    expect(lastProps(mockChooser).canWrite).toBe(false);
  });

  it("shows a load error", () => {
    mockHook.error = true;
    expect(has(render(), "recurring-load-error")).toBe(true);
  });
});
