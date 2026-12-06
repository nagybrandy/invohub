// components/invoices/composer/StepPartner.test.tsx
// Owner feedback 2026-11-06: the partner suggestion list opened *behind* the
// partner-details card and over the "Másolás korábbi számlából" link. On web
// every RN View is its own stacking context (z-index: 0), so the picker's
// inner z-40 never competed with its later siblings — the wrapping field
// itself has to out-stack them.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { StepPartner } from "@/components/invoices/composer/StepPartner";
import type { InvoiceComposerState } from "@/components/invoices/composer/useInvoiceComposer";

jest.mock("expo-router", () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const mockSearch: { groups: unknown[]; status: string; retryAfterSeconds: number; retry: jest.Mock; reset: jest.Mock } = {
  groups: [],
  status: "ready",
  retryAfterSeconds: 0,
  retry: jest.fn(),
  reset: jest.fn(),
};
const mockUsePartnerSearch = jest.fn((_query: string, _enabled: boolean) => mockSearch);
const mockResolve = jest.fn();
jest.mock("@/hooks/usePartnerSearch", () => ({
  usePartnerSearch: (q: string, enabled: boolean) => mockUsePartnerSearch(q, enabled),
  resolvePartnerPick: (...a: unknown[]) => mockResolve(...a),
}));
jest.mock("@/components/ui/spinner", () => {
  const { View } = require("react-native");
  return { Spinner: View };
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ foreground: "#000", muted: "#666", primary: "#4f46e5" }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/layout/AnchoredPopover", () => ({
  MENU_PANEL_CLASS: "",
  AnchoredPopover: ({ anchor }: { anchor: React.ReactNode }) => anchor,
}));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/input", () => {
  const ReactLib = require("react");
  const { TextInput } = require("react-native");
  return {
    Input: ({ children }: { children?: React.ReactNode }) => children ?? null,
    InputField: ReactLib.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      ReactLib.createElement(TextInput, { ref, ...props })
    ),
  };
});

const t = (key: string) => key;

function composer(overrides: Partial<InvoiceComposerState> = {}) {
  const noop = jest.fn();
  return {
    t,
    clients: [],
    clientId: undefined,
    documentType: "invoice",
    clientName: "abc",
    clientTaxNumber: "",
    clientEmail: "",
    clientCountry: "Magyarország",
    clientZip: "",
    clientCity: "",
    clientAddress: "",
    setClientName: noop,
    setClientTaxNumber: noop,
    setClientEmail: noop,
    setClientCountry: noop,
    setClientZip: noop,
    setClientCity: noop,
    setClientAddress: noop,
    handleSelectClient: noop,
    clearClient: noop,
    showClientDetails: true,
    setShowClientDetails: noop,
    errors: {},
    focusField: null,
    clearFocusField: noop,
    copyInvoices: [],
    ...overrides,
  } as unknown as InvoiceComposerState & { copyInvoices: never[] };
}

function zIndexOf(className: string): number {
  const match = className.match(/(?:^|\s)z-(\d+)(?:\s|$)/);
  return match ? Number(match[1]) : 0;
}

describe("StepPartner — suggestion list stacking", () => {
  it("stacks the partner field above the copy-from link and the partner details card", () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<StepPartner {...composer()} />);
    });

    const field = tree.root.findAll(
      (n) =>
        n.props?.testID === "form-field" &&
        n.findAll((c) => c.props?.testID === "composer-partner-picker").length > 0
    )[0];
    expect(field).toBeTruthy();
    const fieldClass = String(field.props.className ?? "");
    expect(fieldClass).toContain("relative");
    expect(zIndexOf(fieldClass)).toBeGreaterThanOrEqual(30);

    // The later siblings it must cover are in the tree, and neither out-stacks it.
    for (const id of ["composer-copy-from", "composer-partner-details"]) {
      const sibling = tree.root.findAll((n) => n.props?.testID === id)[0];
      expect(sibling).toBeTruthy();
      expect(zIndexOf(String(sibling.props.className ?? ""))).toBeLessThan(zIndexOf(fieldClass));
    }
  });

  it("renders the suggestion list inside the stacked field, with the copy link after it in the tree", () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<StepPartner {...composer()} />);
    });
    act(() => {
      tree.root.findAll((n) => n.props?.testID === "composer-partner-search")[0].props.onFocus?.();
    });
    expect(tree.root.findAll((n) => n.props?.testID === "composer-partner-results").length).toBeGreaterThan(0);
    expect(JSON.stringify(tree.toJSON())).toContain("invoices.partnerSearch.noResultsTitle");
    expect(tree.root.findAll((n) => n.props?.testID === "composer-copy-from").length).toBeGreaterThan(0);
  });
});

describe("StepPartner — automatic partner saving note", () => {
  const render = (overrides: Partial<InvoiceComposerState>) => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<StepPartner {...composer(overrides)} />);
    });
    return JSON.stringify(tree.toJSON());
  };

  it("tells the user a not-yet-saved buyer is saved on issue", () => {
    expect(render({})).toContain("invoices.partnerAutoSave.willSave");
  });

  it("is hidden for an already saved partner, a proforma, or an empty field", () => {
    expect(render({ clientId: "c1" } as never)).not.toContain("invoices.partnerAutoSave.willSave");
    expect(render({ documentType: "proforma" } as never)).not.toContain("invoices.partnerAutoSave.willSave");
    expect(render({ clientName: "" })).not.toContain("invoices.partnerAutoSave.willSave");
  });
});


describe("StepPartner — unified search wiring", () => {
  const dirHit = { source: "directory", key: "directory:11111111", name: "Duna Kft.", taxNumber: "11111111-2-41", city: "Budapest", zipCode: "1051", address: "Fő utca 1.", country: "HU" };
  const evHit = { source: "nav", key: "nav:22222222", name: "Kiss Ede e.v.", taxNumber: "22222222-1-41", city: "Győr", country: "HU", soleProprietor: true, addressHidden: true, pickToken: "tok" };

  function mountWith(overrides: Partial<InvoiceComposerState>, groups: unknown[]) {
    mockSearch.groups = groups;
    mockSearch.status = "ready";
    const c = composer({ clientName: "kiss", ...overrides });
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<StepPartner {...c} />);
    });
    act(() => {
      tree.root.findAll((n) => n.props?.testID === "composer-partner-search")[0].props.onFocus?.();
    });
    const press = async (hitKey: string) => {
      await act(async () => {
        tree.root.findAll((n) => n.props?.testID === `composer-partner-hit-${hitKey}`)[0].props.onPress();
      });
    };
    return { tree, c, press, text: () => JSON.stringify(tree.toJSON()) };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockSearch.groups = [];
    mockSearch.status = "ready";
  });

  it("searches only while no saved partner is picked", () => {
    mountWith({ clientId: undefined } as never, []);
    expect(mockUsePartnerSearch).toHaveBeenLastCalledWith("kiss", true);
    mountWith({ clientId: "c1" } as never, []);
    expect(mockUsePartnerSearch).toHaveBeenLastCalledWith("kiss", false);
  });

  it("picking an organisation hit fills the whole buyer from the list, shows the source chip and never resolves", async () => {
    const { c, press, text } = mountWith({}, [{ source: "directory", hits: [dirHit] }]);
    await press("directory:11111111");
    expect(c.setClientName).toHaveBeenCalledWith("Duna Kft.");
    expect(c.setClientTaxNumber).toHaveBeenCalledWith("11111111-2-41");
    expect(c.setClientZip).toHaveBeenCalledWith("1051");
    expect(c.setClientCity).toHaveBeenCalledWith("Budapest");
    expect(c.setClientAddress).toHaveBeenCalledWith("Fő utca 1.");
    expect(c.setClientEmail).toHaveBeenCalledWith("");
    expect(mockResolve).not.toHaveBeenCalled();
    expect(text()).toContain("invoices.partnerSearch.groupDirectory");
    expect(text()).toContain("composer-partner-source-chip");
  });

  it("picking an EV hit resolves the address with its pickToken and fills it (test 40)", async () => {
    mockResolve.mockResolvedValue({ name: "Kiss Ede e.v.", taxNumber: "22222222-1-41", zipCode: "9021", city: "Győr", address: "Magán utca 5.", country: "HU" });
    const { c, press, text } = mountWith({}, [{ source: "nav", hits: [evHit] }]);
    await press("nav:22222222");
    expect(mockResolve).toHaveBeenCalledWith("tok");
    expect(c.setClientAddress).toHaveBeenCalledWith("Magán utca 5.");
    expect(c.setClientZip).toHaveBeenCalledWith("9021");
    expect(text()).not.toContain("invoices.partnerSearch.resolveFailed");
  });

  it("when resolving fails the name and adószám are filled, the address is left to the user with an inline message", async () => {
    mockResolve.mockResolvedValue(null);
    const { c, press, text } = mountWith({}, [{ source: "nav", hits: [evHit] }]);
    await press("nav:22222222");
    expect(c.setClientName).toHaveBeenCalledWith("Kiss Ede e.v.");
    expect(c.setClientTaxNumber).toHaveBeenCalledWith("22222222-1-41");
    // the address fields are emptied for the user to type, never guessed
    expect(c.setClientAddress).toHaveBeenCalledWith("");
    expect(c.setClientZip).toHaveBeenCalledWith("");
    expect(text()).toContain("invoices.partnerSearch.resolveFailed");
  });

  it("an address-hidden hit without a token is treated like a failed resolve", async () => {
    const { c, press, text } = mountWith({}, [{ source: "nav", hits: [{ ...evHit, pickToken: undefined }] }]);
    await press("nav:22222222");
    expect(mockResolve).not.toHaveBeenCalled();
    expect(c.setClientAddress).toHaveBeenCalledWith("");
    expect(text()).toContain("invoices.partnerSearch.resolveFailed");
  });

  it("passes the search state and retry through to the picker, and resets/resumes on blur/focus", () => {
    mockSearch.status = "error";
    const c = composer({ clientName: "kiss" });
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<StepPartner {...c} />);
    });
    act(() => {
      tree.root.findAll((n) => n.props?.testID === "composer-partner-search")[0].props.onFocus?.();
    });
    expect(mockSearch.retry).toHaveBeenCalled(); // focus resumes the search
    act(() => {
      tree.root.findAll((n) => n.props?.testID === "composer-partner-retry")[0].props.onPress();
    });
    expect(mockSearch.retry).toHaveBeenCalledTimes(2);
  });
});
