import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { PostIssuePartnerNotice } from "@/components/invoices/PostIssuePartnerNotice";
import { rememberPartnerAutoSaveNotice } from "@/lib/invoices/partner-autosave-notice";

const mockShow = jest.fn();
const mockPush = jest.fn();

jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o ? `${key}|${JSON.stringify(o)}` : key) }),
}));
jest.mock("@/components/ui/toast", () => ({
  useToast: () => ({ show: mockShow, close: jest.fn() }),
  Toast: ({ children }: { children?: React.ReactNode }) => children ?? null,
  ToastTitle: ({ children }: { children?: React.ReactNode }) => children ?? null,
  ToastDescription: ({ children }: { children?: React.ReactNode }) => children ?? null,
}));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#4f46e5", muted: "#666", foreground: "#000" }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));

const notice = (over = {}) => ({
  kind: "created" as const,
  clientId: "c1",
  name: "Acme Kft.",
  address: "1051 Budapest, Fő u. 1",
  changed: [],
  private: false,
  ...over,
});

function render(id = "inv1") {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<PostIssuePartnerNotice invoiceId={id} />);
  });
  return tree;
}

beforeEach(() => jest.clearAllMocks());

describe("PostIssuePartnerNotice", () => {
  it("shows a toast and the inline note for a created partner, linking to the partner", () => {
    rememberPartnerAutoSaveNotice("inv1", notice());
    const tree = render();
    expect(mockShow).toHaveBeenCalledTimes(1);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("invoices.partnerAutoSave.inlineNote");
    // Link text is "Partner megnyitása"; the toast carries the short "Megnyitás".
    expect(json).toContain("invoices.partnerAutoSave.openPartner");
    expect(json).toContain("partner-autosave-icon");
    act(() => {
      tree.root.findAll((n) => n.props?.accessibilityRole === "link")[0].props.onPress();
    });
    expect(mockPush).toHaveBeenCalled();
  });

  it("puts an open action on the toast that goes to the partner", () => {
    rememberPartnerAutoSaveNotice("inv1", notice({ kind: "updated", changed: ["name"] }));
    render();
    const el = mockShow.mock.calls[0][0].render({ id: "1" }) as React.ReactElement;
    let toastTree!: TestRenderer.ReactTestRenderer;
    act(() => {
      toastTree = TestRenderer.create(el);
    });
    expect(JSON.stringify(toastTree.toJSON())).toContain("invoices.partnerAutoSave.open");
    act(() => {
      toastTree.root.findAll((n) => n.props?.testID === "partner-autosave-toast-open")[0].props.onPress();
    });
    expect(mockPush).toHaveBeenCalled();
  });

  it("toasts an update but renders no inline note", () => {
    rememberPartnerAutoSaveNotice("inv1", notice({ kind: "updated", changed: ["address"] }));
    const tree = render();
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).not.toContain("inlineNote");
  });

  it("renders nothing and no toast when there is no notice", () => {
    const tree = render("nothing-here");
    expect(mockShow).not.toHaveBeenCalled();
    expect(tree.toJSON()).toBeNull();
  });
});
