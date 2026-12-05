// The composer's PDF view: every region of the in-app paper is a button that
// opens that field's editor (popover on desktop, bottom sheet on a 375px
// phone); empty required fields carry a red outline + "!" badge + an accessible
// state that clear once the field is filled; locked regions point at Settings.
import * as React from "react";
import { useWindowDimensions } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import { ComposerPdfView } from "@/components/invoices/composer/ComposerPdfView";
import { composerRegions } from "@/components/invoices/composer/composer-regions";
import { addDaysIso } from "@/components/invoices/composer/useInvoiceComposer";
import { routes } from "@/lib/navigation";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("@/hooks/usePdfTemplate", () => ({
  usePdfTemplate: () => ({ template: require("@/lib/invoices/pdf-template/defaults").DEFAULT_PDF_TEMPLATE }),
}));

// The editors' content has its own coverage; stub the heavy section components.
jest.mock("@/components/invoices/composer/StepPartner", () => ({
  StepPartner: () => {
    const { View } = require("react-native");
    return <View testID="editor-content-buyer" />;
  },
}));
jest.mock("@/components/invoices/composer/StepDatesPayment", () => ({
  StepDatesPayment: () => {
    const { View } = require("react-native");
    return <View testID="editor-content-dates" />;
  },
}));
let lastLineRowProps: Record<string, unknown> = {};
jest.mock("@/components/invoices/composer/LineItemRow", () => ({
  LineItemRow: (props: Record<string, unknown>) => {
    lastLineRowProps = props;
    const { View } = require("react-native");
    return <View testID="editor-content-line" />;
  },
}));
jest.mock("@/components/invoices/composer/DispatchCard", () => ({
  DispatchCard: () => {
    const { View } = require("react-native");
    return <View testID="editor-content-dispatch" />;
  },
}));
jest.mock("@/components/invoices/composer/MoreSettingsCard", () => ({
  MoreSettingsCard: () => {
    const { View } = require("react-native");
    return <View testID="editor-content-more-settings" />;
  },
}));
jest.mock("@/components/ui/sheet", () => ({
  Sheet: ({ open, children, footer, presentation }: { open: boolean; children: React.ReactNode; footer?: React.ReactNode; presentation?: string }) => {
    const { View } = require("react-native");
    return open ? (
      <View testID="composer-editor-sheet" accessibilityHint={`presentation:${presentation}`}>
        {children}
        {footer}
      </View>
    ) : null;
  },
}));

const mockWidth = useWindowDimensions as jest.Mock;
const t = (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key);
const TODAY = new Date().toISOString().slice(0, 10);

type Fields = {
  clientName: string;
  clientZip: string;
  clientCity: string;
  clientAddress: string;
  description: string;
  vatExempt: boolean;
  focusField: string | null;
  invoiceType: "invoice" | "modify";
  currency: "HUF" | "EUR";
  profileIncomplete: boolean;
};

function makeComposer(f: Partial<Fields> = {}) {
  const fields: Fields = {
    clientName: "",
    clientZip: "",
    clientCity: "",
    clientAddress: "",
    description: "",
    vatExempt: false,
    focusField: null,
    invoiceType: "invoice",
    currency: "HUF",
    profileIncomplete: false,
    ...f,
  };
  const lineItems = [makeLineItem({ id: "l1", description: fields.description, unitPrice: 100 })];
  const composer = {
    t,
    mode: "create" as const,
    documentType: "invoice" as const,
    documentTabsDisabled: false,
    issueDate: TODAY,
    fulfillmentDate: TODAY,
    dueDate: addDaysIso(TODAY, 8),
    paymentMethod: "transfer" as const,
    currency: fields.currency,
    language: "hu" as const,
    exchangeRate: "",
    clientName: fields.clientName,
    clientZip: fields.clientZip,
    clientCity: fields.clientCity,
    clientAddress: fields.clientAddress,
    clientCountry: "Magyarország",
    clientTaxNumber: "",
    clientEuVatNumber: "",
    clientEmail: "",
    emailOnSend: false,
    lineItems,
    products: [],
    notes: "",
    recentInvoices: [],
    company: { name: "Acme Kft.", vatExempt: fields.vatExempt, address: "Fő u. 1.", city: "Budapest", zipCode: "1011" },
    companyProfileIncomplete: fields.profileIncomplete,
    focusField: fields.focusField,
    clearFocusField: jest.fn(),
    draftInvoice: makeInvoice({
      invoiceNumber: "",
      documentType: fields.invoiceType,
      currency: fields.currency,
      status: "draft",
      clientName: fields.clientName || "—",
      lineItems,
    }),
    addLineItem: jest.fn(),
    updateLineItem: jest.fn(),
    removeLineItem: jest.fn(),
    setNotes: jest.fn(),
    setDocumentType: jest.fn(),
  };
  return composer;
}

type TestComposer = ReturnType<typeof makeComposer>;

function regionsOf(c: TestComposer, attempted = false) {
  return composerRegions({ ...(c as never), today: TODAY, attempted, company: c.company as never });
}

function render(c: TestComposer, { attempted = false, width = 1440 } = {}) {
  mockWidth.mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
  const onOpenExactPdf = jest.fn();
  const element = (next: TestComposer, att: boolean, openRequest: { id: never; nonce: number } | null = null) => (
    <ComposerPdfView composer={next as never} regions={regionsOf(next, att)} onOpenExactPdf={onOpenExactPdf} openRequest={openRequest} />
  );
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(element(c, attempted));
  });
  return { tree, onOpenExactPdf, update: (next: TestComposer, att = attempted) => act(() => tree.update(element(next, att))),
    request: (next: TestComposer, id: string) => act(() => tree.update(element(next, attempted, { id: id as never, nonce: Math.random() }))) };
}

const find = (tree: TestRenderer.ReactTestRenderer, testID: string) =>
  tree.root.findAll((n) => n.props?.testID === testID && typeof n.type === "string");
const press = (tree: TestRenderer.ReactTestRenderer, testID: string) =>
  act(() => {
    tree.root.findAll((n) => n.props?.testID === testID && typeof n.props.onPress === "function")[0].props.onPress();
  });

beforeEach(() => {
  mockPush.mockClear();
  lastLineRowProps = {};
});

describe("ComposerPdfView — regions open their editor", () => {
  it("clicking the buyer opens the buyer editor", () => {
    const { tree } = render(makeComposer());
    expect(find(tree, "composer-editor-popover")).toHaveLength(0);
    press(tree, "composer-region-buyer");
    expect(find(tree, "composer-editor-popover")).toHaveLength(1);
    expect(find(tree, "editor-content-buyer")).toHaveLength(1);
  });

  it("a date region opens the dates editor, a line opens the line editor", () => {
    const { tree } = render(makeComposer());
    press(tree, "composer-region-dueDate");
    expect(find(tree, "editor-content-dates")).toHaveLength(1);
    press(tree, "composer-region-line:l1");
    expect(find(tree, "editor-content-line")).toHaveLength(1);
    expect(find(tree, "editor-content-dates")).toHaveLength(0); // one editor at a time
  });

  it("'Kész' closes the editor", () => {
    const { tree } = render(makeComposer());
    press(tree, "composer-region-buyer");
    press(tree, "composer-editor-done");
    expect(find(tree, "composer-editor-popover")).toHaveLength(0);
  });

  it("a locked region shows the Settings link", () => {
    const { tree } = render(makeComposer());
    press(tree, "composer-region-seller");
    expect(find(tree, "composer-locked-seller")).toHaveLength(1);
    press(tree, "composer-locked-seller-link");
    expect(mockPush).toHaveBeenCalledWith(routes.settingsCompany);
  });

  it("'+ Tétel' adds a line", () => {
    const c = makeComposer();
    const { tree } = render(c);
    press(tree, "composer-region-addLine");
    expect(c.addLineItem).toHaveBeenCalled();
  });

  it("'Pontos PDF megnyitása' opens the real PDF", () => {
    const { tree, onOpenExactPdf } = render(makeComposer());
    press(tree, "composer-open-exact-pdf");
    expect(onOpenExactPdf).toHaveBeenCalled();
  });

  it("a failed Kiállítás (attempted + focusField) opens the first failing region", () => {
    const { tree } = render(makeComposer({ focusField: "clientName" }), { attempted: true });
    expect(find(tree, "editor-content-buyer")).toHaveLength(1);
  });
});

describe("ComposerPdfView — required fields are red, not colour only", () => {
  it("an empty buyer and first line get the '!' badge, an accessible state and a message", () => {
    const { tree } = render(makeComposer());
    for (const id of ["buyer", "line:l1"]) {
      expect(find(tree, `composer-region-badge-${id}`)).toHaveLength(1);
      const button = tree.root.findAll((n) => n.props?.testID === `composer-region-${id}` && n.props.accessibilityLabel)[0];
      expect(button.props.accessibilityLabel).toContain("composer.region.state.missing");
      expect(find(tree, `composer-region-message-${id}`)).toHaveLength(1);
    }
    // a prefilled default is quiet: tag, no badge
    expect(find(tree, "composer-region-badge-issueDate")).toHaveLength(0);
    expect(find(tree, "composer-region-default-issueDate")).toHaveLength(1);
  });

  it("the badge clears once the field is filled", () => {
    const empty = makeComposer();
    const { tree, update } = render(empty);
    expect(find(tree, "composer-region-badge-buyer")).toHaveLength(1);
    update(makeComposer({ clientName: "Acme", clientZip: "1011", clientCity: "Budapest", clientAddress: "Fő u. 1.", description: "Munka" }));
    expect(find(tree, "composer-region-badge-buyer")).toHaveLength(0);
    expect(find(tree, "composer-region-badge-line:l1")).toHaveLength(0);
  });

  it("a name without an address is still red for Kiállítás", () => {
    const { tree } = render(makeComposer({ clientName: "Acme", description: "Munka" }));
    expect(find(tree, "composer-region-badge-buyer")).toHaveLength(1);
  });

  it("a failed attempt escalates every missing region to the error state", () => {
    const { tree } = render(makeComposer(), { attempted: true });
    const buyer = tree.root.findAll((n) => n.props?.testID === "composer-region-buyer" && n.props.accessibilityLabel)[0];
    expect(buyer.props.accessibilityLabel).toContain("composer.region.state.error");
    expect(find(tree, "composer-region-badge-line:l1")).toHaveLength(1);
  });

  it("the rail lists what is still needed and opens that region", () => {
    const { tree } = render(makeComposer());
    expect(find(tree, "composer-todo-buyer")).toHaveLength(1);
    press(tree, "composer-todo-buyer");
    expect(find(tree, "editor-content-buyer")).toHaveLength(1);
  });

  it("says everything is there when nothing is missing", () => {
    const { tree } = render(
      makeComposer({ clientName: "Acme", clientZip: "1011", clientCity: "Budapest", clientAddress: "Fő u. 1.", description: "Munka" })
    );
    expect(JSON.stringify(tree.toJSON())).toContain("composer.todo.allDone");
  });
});

describe("ComposerPdfView — layout", () => {
  it("at 375px an editor is a bottom sheet, not a popover", () => {
    const { tree } = render(makeComposer(), { width: 375 });
    press(tree, "composer-region-buyer");
    expect(find(tree, "composer-editor-popover")).toHaveLength(0);
    const sheet = find(tree, "composer-editor-sheet");
    expect(sheet).toHaveLength(1);
    expect(sheet[0].props.accessibilityHint).toBe("presentation:sheet");
  });

  it("on desktop an editor is a popover, not a sheet", () => {
    const { tree } = render(makeComposer(), { width: 1440 });
    press(tree, "composer-region-buyer");
    expect(find(tree, "composer-editor-sheet")).toHaveLength(0);
    expect(find(tree, "composer-editor-popover")).toHaveLength(1);
  });
});

describe("ComposerPdfView — AAM", () => {
  it("the line editor has no ÁFA picker until 'Eltérés'", () => {
    const { tree } = render(makeComposer({ vatExempt: true, description: "Munka" }));
    press(tree, "composer-region-line:l1");
    expect(lastLineRowProps.aam).toBe(true);
    expect(find(tree, "composer-aam-line")).toHaveLength(1);
    press(tree, "composer-aam-deviate");
    expect(lastLineRowProps.aam).toBe(false);
  });

  it("a non-AAM line editor shows the ÁFA picker and no AAM line", () => {
    const { tree } = render(makeComposer({ description: "Munka" }));
    press(tree, "composer-region-line:l1");
    expect(lastLineRowProps.aam).toBe(false);
    expect(find(tree, "composer-aam-line")).toHaveLength(0);
  });
});

describe("ComposerPdfView — helyesbítő lines", () => {
  it("lets a correction line keep a negative quantity, like the table view", () => {
    const { tree } = render(makeComposer({ invoiceType: "modify", description: "Munka" }));
    press(tree, "composer-region-line:l1");
    expect(lastLineRowProps.allowNegativeQuantity).toBe(true);
  });

  it("clamps at zero on an ordinary invoice", () => {
    const { tree } = render(makeComposer({ description: "Munka" }));
    press(tree, "composer-region-line:l1");
    expect(lastLineRowProps.allowNegativeQuantity).toBe(false);
  });
});

describe("ComposerPdfView — foreign currency without a rate", () => {
  it("shows an empty Árfolyam cell with its red '!' on the paper", () => {
    const { tree } = render(makeComposer({ currency: "EUR", description: "Munka" }));
    expect(find(tree, "composer-region-exchangeRate")).toHaveLength(1);
    expect(find(tree, "composer-region-badge-exchangeRate")).toHaveLength(1);
    press(tree, "composer-region-exchangeRate");
    expect(find(tree, "editor-content-dates")).toHaveLength(1);
  });

  it("has no Árfolyam region for HUF", () => {
    const { tree } = render(makeComposer({ description: "Munka" }));
    expect(find(tree, "composer-region-exchangeRate")).toHaveLength(0);
  });
});

describe("ComposerPdfView — Nyelv és kiküldés", () => {
  it("opens the language / e-mail-on-issue cards from its own region", () => {
    const { tree } = render(makeComposer({ description: "Munka" }));
    press(tree, "composer-region-dispatch");
    expect(find(tree, "editor-content-dispatch")).toHaveLength(1);
    expect(find(tree, "editor-content-more-settings")).toHaveLength(1);
  });
});

describe("ComposerPdfView — popover is anchored to the clicked region", () => {
  function renderMeasured(rects: { area: number[]; region: number[] }) {
    mockWidth.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
    // The jest View mock is a class: give its instances a measureInWindow.
    const RNView = require("react-native").View;
    RNView.prototype.measureInWindow = function (this: { props: { testID?: string } }, cb: (...n: number[]) => void) {
      cb(...(this.props.testID === "composer-region-buyer" ? rects.region : rects.area));
    };
    const c = makeComposer();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<ComposerPdfView composer={c as never} regions={regionsOf(c)} onOpenExactPdf={jest.fn()} />);
    });
    return tree;
  }

  it("opens below the region", () => {
    const tree = renderMeasured({ area: [100, 50, 900, 2000], region: [300, 200, 150, 40] });
    press(tree, "composer-region-buyer");
    const style = find(tree, "composer-editor-popover")[0].props.style;
    expect(style).toEqual({ top: 200 + 40 - 50 + 6, left: 200 });
  });

  it("flips above near the bottom edge", () => {
    const tree = renderMeasured({ area: [100, 50, 900, 2000], region: [300, 800, 150, 40] });
    press(tree, "composer-region-buyer");
    expect(find(tree, "composer-editor-popover")[0].props.style.top).toBe(800 - 50 - 480 - 6);
  });
});

describe("ComposerPdfView — 375px", () => {
  it("keeps every region's tap target at least 44px after the paper is scaled down", () => {
    const { tree } = render(makeComposer(), { width: 375 });
    const inner = tree.root.findAll((n) => n.props?.testID === "composer-region-target-buyer" && n.type === "View")[0];
    const scale = (375 - 24) / 560;
    expect(inner.props.style.minHeight * scale).toBeGreaterThanOrEqual(43.9);
  });

  it("puts a compact checklist above the paper on phones, beside/below it on desktop", () => {
    const order = (width: number) => {
      const { tree } = render(makeComposer(), { width });
      const json = JSON.stringify(tree.toJSON());
      return json.indexOf("composer-todo-rail") < json.indexOf("invoice-paper");
    };
    expect(order(375)).toBe(true);
    expect(order(1440)).toBe(false);
  });

  it("opens the region an openRequest names (the missing-count chip)", () => {
    const c = makeComposer();
    const { tree, request } = render(c, { width: 375 });
    request(c, "buyer");
    expect(find(tree, "editor-content-buyer")).toHaveLength(1);
  });
});

describe("ComposerPdfView — round 2 polish", () => {
  const text = (tree: TestRenderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());

  it("the hint takes its own full-width line so it cannot wrap word by word", () => {
    const { tree } = render(makeComposer(), { width: 375 });
    const hint = tree.root.findAll((n) => n.type === "Text" && n.props.children === "composer.pdf.hint")[0];
    expect(hint.props.className).toContain("w-full");
  });

  it("ALAP is an inline chip, never absolutely positioned", () => {
    const { tree } = render(makeComposer());
    const tag = find(tree, "composer-region-default-issueDate")[0];
    expect(tag.props.className).not.toContain("absolute");
  });

  it("an incomplete seller shows only a short message and opens Settings, not an editor", () => {
    const { tree } = render(makeComposer({ profileIncomplete: true }));
    expect(find(tree, "composer-region-message-seller")).toHaveLength(1);
    expect(text(tree)).toContain("composer.region.sellerMissing");
    expect(text(tree)).not.toContain("invoices.composer.companyProfileIncomplete");
    press(tree, "composer-region-seller");
    expect(mockPush).toHaveBeenCalledWith(routes.settingsCompany);
    expect(find(tree, "composer-editor-popover")).toHaveLength(0);
  });

  it("an empty buyer shows a placeholder, not a dash, in a full-width region at least 56px tall", () => {
    const { tree } = render(makeComposer(), { width: 1440 });
    expect(text(tree)).toContain("composer.pdf.emptyBuyer");
    const target = find(tree, "composer-region-target-buyer")[0];
    const scale = Math.min(1.3, (1440 - 24) / 560);
    expect(target.props.style.minHeight * scale).toBeGreaterThanOrEqual(55.9);
    const region = tree.root.findAll((n) => n.props?.testID === "composer-region-buyer" && n.props.className)[0];
    expect(region.props.className).toContain("self-stretch");
  });
});
