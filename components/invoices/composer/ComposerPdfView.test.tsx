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
// The paper is the real renderer's display list; the server round trip and the
// font loading have their own tests (usePaperLayout, use-paper-fonts).
let mockLayout: Record<string, unknown> = {};
let mockLayoutInvoice: unknown;
let mockFontsReady = true;
jest.mock("@/hooks/usePaperLayout", () => ({
  usePaperLayout: (invoice: unknown) => {
    mockLayoutInvoice = invoice;
    return mockLayout;
  },
}));
jest.mock("@/lib/ui/use-paper-fonts", () => ({ usePaperFonts: () => mockFontsReady }));
jest.mock("react-native-svg", () => {
  const R = require("react");
  const host = (name: string) => {
    const C = (props: Record<string, unknown>) => R.createElement(name, props, props.children);
    C.displayName = name;
    return C;
  };
  return { __esModule: true, default: host("Svg"), Svg: host("Svg"), Rect: host("Rect"), Line: host("Line"), Path: host("Path"), Circle: host("Circle"), G: host("G"), Image: host("SvgImage"), Text: host("SvgText") };
});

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

const PAGE = { w: 595.28, h: 841.89 };
/** What the server would report for a composer: a rect per printed region. */
function makeList(opts: { rate?: boolean; notes?: boolean; lineIds?: string[]; buyerH?: number } = {}) {
  const r = (id: string, x: number, y: number, w = 120, h = 24) => ({ id, page: 0, x, y, w, h });
  const regions = [
    r("seller", 34, 34, 200, 40),
    r("docType", 400, 34, 160, 26),
    r("number", 400, 62, 160, 14),
    r("issueDate", 34, 130, 100, 36),
    r("fulfillmentDate", 134, 130, 100, 36),
    r("dueDate", 234, 130, 100, 36),
    r("paymentMethod", 334, 130, 100, 36),
    r("currency", 434, 130, 100, 36),
    ...(opts.rate ? [r("exchangeRate", 534, 130, 30, 36)] : []),
    r("seller", 34, 190, 250, 70),
    r("buyer", 300, 190, 250, opts.buyerH ?? 70),
    r("itemsTable", 34, 290, 527, 22),
    ...(opts.lineIds ?? ["l1"]).map((id, i) => r(`line:${id}`, 34, 314 + i * 30, 527, 28)),
    r("totals", 34, 450, 527, 90),
    r("bankAccount", 34, 560, 250, 40),
    r("dueDate", 284, 560, 250, 40),
    ...(opts.notes ? [r("notes", 34, 620, 527, 40)] : []),
    r("footer", 34, 800, 527, 30),
  ];
  return { v: 1, pageSize: PAGE, pages: [[]], regions, fonts: [] };
}
const setLayout = (over: Record<string, unknown> = {}, list: ReturnType<typeof makeList> | null = makeList()) => {
  mockLayout = { list, logoUri: null, loading: false, error: null, retry: jest.fn(), ...over };
};
// px per PDF point on the 1440px desktop stage (paper scale caps at 130%)
const K_DESKTOP = (560 * 1.3) / PAGE.w;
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
  mockFontsReady = true;
  setLayout();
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
      expect(button.props.accessibilityLabel).toMatch(/composer\.region\.state\.(missing|error)/);
      // the message is not drawn over the printed text (accessibility hint, rail and editor carry it)
      expect(find(tree, `composer-region-message-${id}`)).toHaveLength(0);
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
  // The rect comes from the layout (no measuring): area padding 12, then rect x k.
  const AREA_PAD = 12;

  it("opens below the region", () => {
    const { tree } = render(makeComposer());
    press(tree, "composer-region-buyer");
    const style = find(tree, "composer-editor-popover")[0].props.style;
    const rect = { x: 300 * K_DESKTOP, y: 190 * K_DESKTOP, h: 70 * K_DESKTOP };
    expect(style.top).toBeCloseTo(rect.y + AREA_PAD + rect.h + 6, 3);
    // clamped inside the paper area: 560 x 130% + 24 padding - 440 wide popover
    expect(style.left).toBeCloseTo(Math.min(rect.x + AREA_PAD, 560 * 1.3 + 24 - 440), 3);
  });

  it("flips above near the bottom edge of the page stack", () => {
    const list = makeList();
    list.regions = list.regions.map((r) => (r.id === "buyer" ? { ...r, y: 800 } : r));
    setLayout({}, list);
    const { tree } = render(makeComposer());
    press(tree, "composer-region-buyer");
    expect(find(tree, "composer-editor-popover")[0].props.style.top).toBeCloseTo(800 * K_DESKTOP + AREA_PAD - 480 - 6, 3);
  });

  it("falls back to the corner when the region has no rect (an empty-notes chrome button)", () => {
    const { tree } = render(makeComposer());
    press(tree, "composer-region-notes");
    expect(find(tree, "composer-editor-popover")[0].props.style).toEqual({ top: 16, right: 16 });
  });
});

describe("ComposerPdfView — fallback anchors", () => {
  it("an empty line still has its button, over the items table header", () => {
    setLayout({}, makeList({ lineIds: [] }));
    const { tree } = render(makeComposer());
    const button = find(tree, "composer-region-line:l1")[0];
    expect(button.props.style.top).toBeCloseTo(290 * K_DESKTOP - button.props.style.height / 2 + (22 * K_DESKTOP) / 2, 0);
    press(tree, "composer-region-line:l1");
    expect(find(tree, "editor-content-line")).toHaveLength(1);
  });

  it("a foreign currency without a printed rate gets an Árfolyam button next to Pénznem", () => {
    const { tree } = render(makeComposer({ currency: "EUR", description: "Munka" }));
    expect(find(tree, "composer-region-exchangeRate")).toHaveLength(1);
    expect(find(tree, "composer-region-currency")).toHaveLength(1);
    expect(find(tree, "composer-region-badge-exchangeRate")).toHaveLength(1);
  });

  it("empty notes are the '+ Megjegyzés' chrome button below the paper; printed notes are a hotspot on the paper", () => {
    const { tree } = render(makeComposer());
    expect(JSON.stringify(tree.toJSON())).toContain("composer.pdf.emptyNotes");
    press(tree, "composer-region-notes");
    expect(find(tree, "composer-editor-popover")).toHaveLength(1);

    setLayout({}, makeList({ notes: true }));
    const printed = render(makeComposer());
    expect(JSON.stringify(printed.tree.toJSON())).not.toContain("composer.pdf.emptyNotes");
    expect(find(printed.tree, "composer-region-notes")[0].props.style.top).toBeDefined();
  });
});

describe("ComposerPdfView — the paper never moves", () => {
  const pageBoxes = (tree: TestRenderer.ReactTestRenderer) =>
    JSON.stringify(find(tree, "paper-page-box-0").map((n) => n.props.style));

  it("region status, messages and the open editor never change the canvas size", () => {
    const empty = render(makeComposer());
    const before = pageBoxes(empty.tree);
    press(empty.tree, "composer-region-buyer");
    expect(pageBoxes(empty.tree)).toBe(before);
    empty.update(makeComposer({ clientName: "Acme", clientZip: "1011", clientCity: "Budapest", clientAddress: "Fő u. 1.", description: "Munka" }));
    expect(pageBoxes(empty.tree)).toBe(before);
    empty.update(makeComposer(), true);
    expect(pageBoxes(empty.tree)).toBe(before);
  });

  it("shows the last good paper while refreshing or after a failed update, with a retry", () => {
    const retry = jest.fn();
    setLayout({ loading: true });
    const refreshing = render(makeComposer());
    expect(find(refreshing.tree, "paper-page-box-0")).toHaveLength(1);
    expect(find(refreshing.tree, "composer-paper-refreshing")).toHaveLength(1);

    setLayout({ error: "boom", retry });
    const failed = render(makeComposer());
    expect(find(failed.tree, "paper-page-box-0")).toHaveLength(1);
    expect(JSON.stringify(failed.tree.toJSON())).toContain("composer.pdf.updateFailed");
    press(failed.tree, "composer-paper-retry");
    expect(retry).toHaveBeenCalled();
  });

  it("before the first answer there is a placeholder of the paper's size, not an empty gap", () => {
    setLayout({ loading: true }, null);
    const { tree } = render(makeComposer());
    expect(find(tree, "composer-paper-loading")).toHaveLength(1);
    expect(find(tree, "paper-page-box-0")).toHaveLength(0);
  });
});

describe("ComposerPdfView — 375px", () => {
  it("keeps every region's tap target at least 44px tall after the paper is scaled down", () => {
    const list = makeList();
    // a 6pt-tall cell (3.8px on screen) with free space around it
    list.regions = [{ id: "buyer", page: 0, x: 300, y: 400, w: 120, h: 6 }, ...list.regions.filter((r) => r.id === "footer")];
    setLayout({}, list);
    const { tree } = render(makeComposer({ clientName: "Acme", clientZip: "1011", clientCity: "Budapest", clientAddress: "Fő u. 1.", description: "Munka" }), { width: 375 });
    // the rect itself is tiny; a tap 15px below it still reaches it through the page's tap layer
    const rect = find(tree, "composer-region-buyer")[0].props.style;
    act(() => {
      tree.root.findAll((n) => n.props?.testID === "composer-paper-tap-0" && typeof n.props.onPress === "function")[0].props.onPress({
        nativeEvent: { locationX: rect.left + 5, locationY: rect.top + rect.height + 15 },
      });
    });
    expect(find(tree, "editor-content-buyer")).toHaveLength(1);
  });

  it("on a phone the checklist folds into the missing-count chip: the paper starts at the top and gets the whole width", () => {
    const { tree } = render(makeComposer(), { width: 375 });
    expect(find(tree, "composer-todo-rail")).toHaveLength(0);
    const desktop = render(makeComposer(), { width: 1440 });
    expect(find(desktop.tree, "composer-todo-rail")).toHaveLength(1);
    // 375 - 8px gutter, not the desktop's 24
    expect(find(tree, "paper-page-box-0")[0].props.style.width).toBeCloseTo(375 - 8, 0);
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

  it("the add links share one toolbar above the paper and still work", () => {
    const c = makeComposer();
    const { tree } = render(c);
    const toolbar = find(tree, "composer-pdf-toolbar")[0];
    const inside = (id: string) => toolbar.findAll((n) => n.props?.testID === id).length > 0;
    expect(toolbar.props.role).toBe("toolbar");
    for (const id of ["composer-region-addLine", "composer-region-notes", "composer-region-dispatch", "composer-zoom-in", "composer-open-exact-pdf"]) {
      expect(inside(id)).toBe(true);
    }
    // the toolbar precedes the paper in the page flow
    const json = JSON.stringify(tree.toJSON());
    expect(json.indexOf("composer-pdf-toolbar")).toBeLessThan(json.indexOf("composer-paper-scroll"));
    press(tree, "composer-region-addLine");
    expect(c.addLineItem).toHaveBeenCalled();
  });

  it("the hint lives in the rail beside the paper, as one line on tablets, short on phones", () => {
    const wide = render(makeComposer(), { width: 1440 });
    const rail = find(wide.tree, "composer-pdf-rail")[0];
    expect(rail.findAll((n) => n.props?.testID === "composer-pdf-hint").length).toBeGreaterThan(0);
    expect(find(wide.tree, "composer-pdf-toolbar")[0].findAll((n) => n.props?.testID === "composer-pdf-hint")).toHaveLength(0);
    const tablet = render(makeComposer(), { width: 900 });
    expect(JSON.stringify(tablet.tree.toJSON())).toContain("composer.pdf.hint");
    expect(find(tablet.tree, "composer-pdf-rail")).toHaveLength(0);
    const phone = render(makeComposer(), { width: 375 });
    const text = JSON.stringify(phone.tree.toJSON());
    expect(text).toContain("composer.pdf.hintShort");
    expect(text).toContain("composer.pdf.addLineShort");
    expect(find(phone.tree, "composer-pdf-toolbar-scroll")).toHaveLength(1);
    // 44px zoom targets on phones only
    expect(find(phone.tree, "composer-zoom-in")[0].props.className ?? "").toContain("h-11");
    expect(find(wide.tree, "composer-zoom-in")[0].props.className ?? "").not.toContain("h-11");
  });

  it("ALAP is a dotted underline plus a small tag drawn over the paper, never in its flow", () => {
    const { tree } = render(makeComposer());
    const tag = find(tree, "composer-region-default-issueDate")[0];
    expect(find(tree, "composer-region-defaultbox-issueDate")[0].props.className).toContain("absolute");
    const box = find(tree, "composer-region-box-issueDate")[0];
    expect(box.props.className).toContain("pointer-events-none");
    expect(find(tree, "composer-region-underline-issueDate")[0].props.className).toContain("border-dotted");
    // web Text drops `style`: the size is a class, the position is a wrapper Box's style
    expect(JSON.stringify(tag.props.style)).not.toMatch(/fontSize|"top"/);
    expect(tag.props.className).toMatch(/text-\[\d(\.\d)?px\]/);
  });

  it("an incomplete seller shows only a short message and opens Settings, not an editor", () => {
    const { tree } = render(makeComposer({ profileIncomplete: true }));
    expect(find(tree, "composer-region-message-seller")).toHaveLength(0);
    expect(find(tree, "composer-region-seller")[0].props.accessibilityHint).toBe("composer.region.sellerMissing");
    press(tree, "composer-region-seller");
    expect(mockPush).toHaveBeenCalledWith(routes.settingsCompany);
    expect(find(tree, "composer-editor-popover")).toHaveLength(0);
  });

  it("an empty red region gets a touch target at least 56px tall", () => {
    const list = makeList();
    list.regions = [{ id: "buyer", page: 0, x: 300, y: 400, w: 120, h: 6 }, ...list.regions.filter((r) => r.id === "footer")];
    setLayout({}, list);
    const { tree } = render(makeComposer(), { width: 1440 });
    const target = find(tree, "composer-region-buyer")[0];
    expect(target.props.style.height).toBeGreaterThanOrEqual(55.9);
  });
});

describe("ComposerPdfView — the canvas is the issued invoice", () => {
  it("asks the server for exactly the draft the exact PDF and the save path use", () => {
    const c = makeComposer({ description: "Munka" });
    render(c);
    expect(mockLayoutInvoice).toBe(c.draftInvoice);
  });

  it("a line without a description is not sent (it is not issued), but keeps its red button on the table header", () => {
    const c = makeComposer();
    c.draftInvoice = { ...c.draftInvoice, lineItems: c.lineItems.filter((item) => item.description.trim()) };
    const { tree } = render(c);
    expect((mockLayoutInvoice as { lineItems: unknown[] }).lineItems).toHaveLength(0);
    setLayout({}, makeList({ lineIds: [] }));
    const again = render(c);
    expect(find(again.tree, "composer-region-badge-line:l1")).toHaveLength(1);
    expect(find(tree, "composer-region-line:l1").length).toBeGreaterThan(0);
  });
});

describe("ComposerPdfView — first load that failed", () => {
  it("shows a compact error box with Retry inside it, and no 'latest version' claim", () => {
    const retry = jest.fn();
    setLayout({ error: "boom", retry }, null);
    const { tree } = render(makeComposer());
    const box = find(tree, "composer-paper-loading")[0]!;
    expect(JSON.stringify(tree.toJSON())).toContain("invoices.preview.loadFailed");
    expect(find(tree, "composer-paper-error")).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain("composer.pdf.updateFailed");
    press(tree, "composer-paper-retry");
    expect(retry).toHaveBeenCalled();
    // the box is compact, not a whole blank A4 sheet
    expect(box.props.style.height).toBeLessThan(300);
  });

  it("keeps the 'latest version' banner when an earlier paper exists", () => {
    setLayout({ error: "boom" });
    const { tree } = render(makeComposer());
    expect(find(tree, "composer-paper-error")).toHaveLength(1);
    expect(find(tree, "paper-page-box-0")).toHaveLength(1);
  });
});

describe("ComposerPdfView — touch", () => {
  const tap = (tree: TestRenderer.ReactTestRenderer, xPt: number, yPt: number, k: number) =>
    act(() => {
      tree.root.findAll((n) => n.props?.testID === "composer-paper-tap-0" && typeof n.props.onPress === "function")[0].props.onPress({ nativeEvent: { locationX: xPt * k, locationY: yPt * k } });
    });
  const K_PHONE = (375 - 8) / PAGE.w;

  it("on a phone a tap between close neighbours goes to the nearest region (docType vs number)", () => {
    const { tree } = render(makeComposer({ description: "Munka" }), { width: 375 });
    tap(tree, 450, 60.4, K_PHONE); // 0.4pt under docType, 1.6pt above number
    expect(find(tree, "composer-editor-sheet")[0].props.accessibilityHint).toBe("presentation:sheet");
    expect(find(tree, "editor-content-dates")).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain("composer.region.label.docType");
  });

  it("a tap far from every region opens nothing", () => {
    const { tree } = render(makeComposer({ description: "Munka" }), { width: 375 });
    tap(tree, 5, 700, K_PHONE);
    expect(find(tree, "composer-editor-sheet")).toHaveLength(0);
  });

  it("desktop has no tap layer: the per-region slop does the job", () => {
    const { tree } = render(makeComposer(), { width: 1440 });
    expect(find(tree, "composer-paper-tap-0")).toHaveLength(0);
  });
});

describe("ComposerPdfView — overlays stay off the printed text", () => {
  it("the '!' badge shrinks with the paper and sits outside the rect corner", () => {
    const phone = render(makeComposer(), { width: 375 });
    const desk = render(makeComposer(), { width: 1440 });
    const small = find(phone.tree, "composer-region-badge-buyer")[0]!.props.style;
    const big = find(desk.tree, "composer-region-badge-buyer")[0]!.props.style;
    expect(small.width).toBeLessThan(big.width);
    expect(small.width).toBeGreaterThanOrEqual(12);
    expect(big.width).toBeLessThanOrEqual(18);
    expect(big.top).toBeLessThan(0);
  });

  it("the ALAP tag is sized from the scale and sits under the rect, not over its text", () => {
    const phone = render(makeComposer(), { width: 375 });
    const desk = render(makeComposer(), { width: 1440 });
    const sizeOf = (tree: TestRenderer.ReactTestRenderer) =>
      Number(/text-\[(\d(?:\.\d)?)px\]/.exec(find(tree, "composer-region-default-issueDate")[0]!.props.className)![1]);
    expect(sizeOf(phone.tree)).toBeLessThanOrEqual(sizeOf(desk.tree));
    const wrap = find(desk.tree, "composer-region-defaultbox-issueDate")[0]!.props.style;
    expect(wrap.top).toBeGreaterThanOrEqual(36 * K_DESKTOP);
  });
});

describe("ComposerPdfView — popover after horizontal scroll", () => {
  it("moves with the paper when the stage is scrolled sideways", () => {
    const { tree } = render(makeComposer());
    const scroller = find(tree, "composer-paper-scroll")[0]!;
    act(() => scroller.props.onScroll({ nativeEvent: { contentOffset: { x: 100, y: 0 } } }));
    press(tree, "composer-region-buyer");
    const left = find(tree, "composer-editor-popover")[0].props.style.left;
    expect(left).toBeCloseTo(300 * K_DESKTOP - 100 + 12, 3);
  });
});

describe("ComposerPdfView — fonts changing", () => {
  it("keeps the previous paper until the new fonts are loaded", () => {
    const twoPages = { ...makeList(), pages: [[], []] };
    const { tree, update } = render(makeComposer());
    expect(find(tree, "paper-page-box-1")).toHaveLength(0);
    mockFontsReady = false;
    setLayout({}, twoPages);
    update(makeComposer());
    expect(find(tree, "paper-page-box-0")).toHaveLength(1);
    expect(find(tree, "paper-page-box-1")).toHaveLength(0);
    expect(find(tree, "composer-paper-loading")).toHaveLength(0);
    expect(find(tree, "composer-paper-refreshing")).toHaveLength(1);
    mockFontsReady = true;
    update(makeComposer());
    expect(find(tree, "paper-page-box-1")).toHaveLength(1);
  });
});

describe("ComposerPdfView — messages live in the rail and the editor, not on the paper", () => {
  it("the rail names what is needed under each entry", () => {
    const { tree } = render(makeComposer());
    expect(find(tree, "composer-todo-message-buyer")).toHaveLength(1);
    expect(find(tree, "composer-region-message-buyer")).toHaveLength(0);
  });

  it("the open editor says what is wrong with its region", () => {
    const { tree } = render(makeComposer());
    press(tree, "composer-region-buyer");
    expect(find(tree, "composer-editor-message")).toHaveLength(1);
  });

  it("a filled region's editor has no message", () => {
    const { tree } = render(makeComposer({ clientName: "Acme", clientZip: "1011", clientCity: "Budapest", clientAddress: "Fő u. 1.", description: "Munka" }));
    press(tree, "composer-region-buyer");
    expect(find(tree, "composer-editor-message")).toHaveLength(0);
  });
});

describe("ComposerPdfView — a line with a price but no description", () => {
  const orphan = () => {
    const c = makeComposer();
    c.lineItems = [makeLineItem({ id: "l1", description: "", unitPrice: 5000, quantity: 2 })];
    return c;
  };

  it("is red with the 'not issued' message, not a quiet ALAP", () => {
    const { tree } = render(orphan());
    expect(find(tree, "composer-region-badge-line:l1")).toHaveLength(1);
    expect(find(tree, "composer-region-default-line:l1")).toHaveLength(0);
    expect(find(tree, "composer-todo-line:l1")).toHaveLength(1);
    expect(find(tree, "composer-todo-message-line:l1")[0].props.children).toBe("composer.region.lineDescriptionMissing");
  });
});
