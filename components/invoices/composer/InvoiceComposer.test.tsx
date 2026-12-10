// components/invoices/composer/InvoiceComposer.test.tsx
// Covers the two behaviours this slice adds to the composer:
//  - the finalized-invoice read-only branch now offers Sztornó/Helyesbítő
//    (not just an explanation) — hidden for a proforma, which storno
//    explicitly refuses (lib/invoices/storno-handler.ts).
//  - a NEW document's finalize buttons are blocked, with a Hungarian
//    notice + link to company settings, when the seller's company profile
//    is missing required fields (lib/companies/completeness.ts).
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
  usePathname: () => "/invoices/new",
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});

const mockUseIsDesktop = jest.fn(() => false);
jest.mock("@/lib/useIsDesktop", () => ({
  useIsDesktop: () => mockUseIsDesktop(),
}));

// The live/saved PDF preview (InvoicePdfPreview, ComposerPreviewButton's
// drawer) renders the real PDF over the network — irrelevant here.
jest.mock("@/components/invoices/InvoicePdfPreview", () => ({
  InvoicePdfPreview: () => null,
}));

// The PDF view's paper is the server's display list (usePaperLayout has its own
// tests): a canned one with a rect for the regions these tests press.
jest.mock("@/hooks/usePaperLayout", () => {
  const regions = ["buyer", "issueDate", "dueDate", "currency", "footer"].map((id, i) => ({ id, page: 0, x: 20, y: 20 + i * 60, w: 200, h: 40 }));
  const list = { v: 1, pageSize: { w: 595.28, h: 841.89 }, pages: [[]], regions, fonts: [] };
  return { usePaperLayout: () => ({ list, logoUri: null, loading: false, error: null, retry: () => {} }) };
});
jest.mock("@/lib/ui/use-paper-fonts", () => ({ usePaperFonts: () => true }));
jest.mock("react-native-svg", () => {
  const R = require("react");
  const host = (name: string) => (props: Record<string, unknown>) => R.createElement(name, props, props.children);
  return { __esModule: true, default: host("Svg"), Svg: host("Svg"), Rect: host("Rect"), Line: host("Line"), Path: host("Path"), Circle: host("Circle"), G: host("G"), Image: host("SvgImage"), Text: host("SvgText") };
});

const mockConfirmAsync = jest.fn();
jest.mock("@/lib/ui/confirm", () => ({
  confirmAsync: (...args: unknown[]) => mockConfirmAsync(...args),
}));

const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
  ApiError: jest.requireActual("@/lib/api/client").ApiError,
}));

const COMPLETE_COMPANY = {
  id: "c1",
  userId: "u1",
  name: "Acme Kft.",
  taxNumber: "12345678-1-23",
  zipCode: "1011",
  city: "Budapest",
  address: "Fő utca 1.",
  // The pre-redesign suites below exercise the table view (the sections);
  // the PDF view has its own describe at the end of this file.
  defaultComposerView: "table",
  createdAt: "",
  updatedAt: "",
};
const mockSaveCompany = jest.fn();
let mockCompany: Record<string, unknown> | null = COMPLETE_COMPANY;
jest.mock("@/hooks/useCompany", () => ({
  useCompany: () => ({
    company: mockCompany,
    loading: false,
    save: (...args: unknown[]) => mockSaveCompany(...args),
    lookup: jest.fn(),
  }),
}));

jest.mock("@/hooks/useClients", () => ({
  useClients: () => ({ clients: [] }),
}));

jest.mock("@/hooks/useProducts", () => ({
  useProducts: () => ({ products: [] }),
}));

const mockAddOrUpdate = jest.fn();
let mockInvoices: unknown[] = [];
jest.mock("@/hooks/useInvoices", () => ({
  useInvoices: () => ({ addOrUpdate: mockAddOrUpdate, invoices: mockInvoices }),
}));

let mockBillingStatus: unknown = null;
jest.mock("@/hooks/useBillingStatus", () => ({
  useBillingStatus: () => ({ status: mockBillingStatus, loading: false, error: null, refetch: jest.fn(), poll: jest.fn() }),
}));
jest.mock("@/components/ui/confirm-dialog", () => {
  const { View } = require("react-native");
  return { ConfirmDialog: (props: { open: boolean; testID?: string }) => (props.open ? <View testID={props.testID ?? "confirm-dialog"} /> : null) };
});

const mockUi = require("@/__tests__/mocks/gluestack-ui");
jest.mock("@/components/ui/box", () => mockUi);
jest.mock("@/components/ui/vstack", () => mockUi);
jest.mock("@/components/ui/hstack", () => mockUi);
jest.mock("@/components/ui/card", () => mockUi);
jest.mock("@/components/ui/text", () => mockUi);
jest.mock("@/components/ui/pressable", () => mockUi);
jest.mock("@/components/ui/badge", () => mockUi);
jest.mock("@/components/ui/button", () => ({
  Button: mockUi.Pressable,
  ButtonText: mockUi.Text,
  ButtonSpinner: mockUi.View,
}));
jest.mock("@/components/ui/input", () => ({ Input: mockUi.View, InputField: mockUi.Text }));
jest.mock("@/components/ui/textarea", () => ({ Textarea: mockUi.View, TextareaInput: mockUi.Text }));
jest.mock("@/components/ui/form-control", () => ({
  FormControl: mockUi.View,
  FormControlLabel: mockUi.View,
  FormControlLabelText: mockUi.Text,
}));
jest.mock("@/components/ui/heading", () => ({ Heading: mockUi.Text }));
jest.mock("@/components/ui/spinner", () => ({ Spinner: mockUi.View }));
jest.mock("@/components/ui/divider", () => ({ Divider: mockUi.View }));
jest.mock("@/components/ui/drawer", () => ({
  Drawer: mockUi.View,
  DrawerBackdrop: mockUi.View,
  DrawerContent: mockUi.View,
  DrawerHeader: mockUi.View,
  DrawerBody: mockUi.View,
  DrawerFooter: mockUi.View,
  DrawerCloseButton: mockUi.Pressable,
}));

// require (not a top-level `import`), on purpose: Babel hoists ES `import`
// statements above plain `const x = require(...)` lines regardless of
// source order, which would pull in InvoiceComposer.tsx — and the
// "@/components/ui/button" mock factory that reads `mockUi` — before
// `mockUi` above is assigned. Every other full-screen-render test in this
// repo (app-pages.smoke.test.tsx, invoice-detail.test.tsx) uses the same
// require-after-mockUi pattern for exactly this reason.
const { InvoiceComposer } = require("@/components/invoices/composer/InvoiceComposer");
import type { UseInvoiceComposerOptions } from "@/components/invoices/composer/useInvoiceComposer";

// A testID prop is set on a Gluestack primitive (e.g. Box) AND flows down
// through to the underlying RN host element via {...props} — both fiber
// nodes match the same testID, so this always returns >=1 entries (2 when
// present, 0 when not); every present-check below uses `.length > 0` and
// every absent-check uses `.length === 0` for exactly that reason.
function findByTestID(tree: TestRenderer.ReactTestRenderer, testID: string) {
  return tree.root.findAllByProps({ testID });
}

async function renderComposer(props: UseInvoiceComposerOptions) {
  let tree: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<InvoiceComposer {...props} />);
    await Promise.resolve();
    await Promise.resolve();
  });
  return tree!;
}

describe("InvoiceComposer — finalized invoice read-only branch", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
  });

  it("offers Sztornó and Helyesbítő for a finalized (non-proforma) invoice", async () => {
    const invoice = makeInvoice({ id: "inv-1", documentType: "invoice", status: "sent" });
    const tree = await renderComposer({ mode: "edit", invoice });

    expect(findByTestID(tree, "composer-readonly-storno").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-readonly-correction").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-readonly-back").length).toBeGreaterThan(0);
  });

  it("hides Sztornó and Helyesbítő for a finalized proforma — storno refuses proforma documents", async () => {
    const invoice = makeInvoice({ id: "inv-1", documentType: "proforma", status: "proforma" });
    const tree = await renderComposer({ mode: "edit", invoice });

    expect(findByTestID(tree, "composer-readonly-storno")).toHaveLength(0);
    expect(findByTestID(tree, "composer-readonly-correction")).toHaveLength(0);
    expect(findByTestID(tree, "composer-readonly-back").length).toBeGreaterThan(0);
  });

  it("renders the normal editable form (no read-only banner) for a draft invoice", async () => {
    const invoice = makeInvoice({ id: "inv-1", status: "draft", invoiceNumber: "" });
    const tree = await renderComposer({ mode: "edit", invoice });

    expect(findByTestID(tree, "composer-readonly-back")).toHaveLength(0);
  });

  it("Sztornó confirms, posts to /storno, and navigates to the new storno document", async () => {
    const invoice = makeInvoice({ id: "inv-1", documentType: "invoice", status: "sent" });
    mockConfirmAsync.mockResolvedValue(true);
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === "/api/invoices/inv-1/storno") {
        return { invoice: makeInvoice({ id: "storno-1", documentType: "storno" }) };
      }
      throw new Error(`unexpected path ${path}`);
    });

    const tree = await renderComposer({ mode: "edit", invoice });
    const [stornoButton] = findByTestID(tree, "composer-readonly-storno");

    await act(async () => {
      stornoButton.props.onPress?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockApiFetch).toHaveBeenCalledWith("/api/invoices/inv-1/storno", { method: "POST" });
    expect(mockReplace).toHaveBeenCalledWith("/invoices/storno-1");
  });

  it("Sztornó does nothing when the confirmation is declined", async () => {
    const invoice = makeInvoice({ id: "inv-1", documentType: "invoice", status: "sent" });
    mockConfirmAsync.mockResolvedValue(false);

    const tree = await renderComposer({ mode: "edit", invoice });
    const [stornoButton] = findByTestID(tree, "composer-readonly-storno");

    await act(async () => {
      stornoButton.props.onPress?.();
      await Promise.resolve();
    });

    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("Helyesbítő confirms, posts to /modify, and navigates to the new correction draft's edit screen", async () => {
    const invoice = makeInvoice({ id: "inv-1", documentType: "invoice", status: "sent" });
    mockConfirmAsync.mockResolvedValue(true);
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === "/api/invoices/inv-1/modify") {
        return { invoice: makeInvoice({ id: "corr-1", documentType: "modify", status: "draft" }) };
      }
      throw new Error(`unexpected path ${path}`);
    });

    const tree = await renderComposer({ mode: "edit", invoice });
    const [correctionButton] = findByTestID(tree, "composer-readonly-correction");

    await act(async () => {
      correctionButton.props.onPress?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockApiFetch).toHaveBeenCalledWith("/api/invoices/inv-1/modify", { method: "POST" });
    expect(mockPush).toHaveBeenCalledWith("/invoices/corr-1/edit");
  });

  it("the back button navigates to the invoice detail page", async () => {
    const invoice = makeInvoice({ id: "inv-1", documentType: "invoice", status: "sent" });
    const tree = await renderComposer({ mode: "edit", invoice });
    const [backButton] = findByTestID(tree, "composer-readonly-back");

    await act(async () => {
      backButton.props.onPress?.();
    });

    expect(mockPush).toHaveBeenCalledWith("/invoices/inv-1");
  });
});

describe("InvoiceComposer — company profile gate on finalize (new document)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockUseIsDesktop.mockReturnValue(true);
  });

  it("shows the incomplete-profile notice and disables the finalize trigger when the company profile is missing fields", async () => {
    mockCompany = { id: "c1", userId: "u1", name: "Acme Kft.", createdAt: "", updatedAt: "" }; // no taxNumber/address/city/zipCode

    const tree = await renderComposer({ mode: "create" });

    expect(findByTestID(tree, "composer-company-profile-incomplete-notice").length).toBeGreaterThan(0);
    const [finalizeTrigger] = findByTestID(tree, "composer-finalize-menu-trigger");
    expect(finalizeTrigger.props.disabled).toBe(true);

    // Save draft must still work — a draft never needs a real number.
    const [saveDraft] = findByTestID(tree, "composer-save-draft");
    expect(saveDraft.props.disabled).toBeFalsy();
  });

  it("does not show the notice, and finalize stays enabled, once the profile is complete", async () => {
    const tree = await renderComposer({ mode: "create" });

    expect(findByTestID(tree, "composer-company-profile-incomplete-notice")).toHaveLength(0);
    const [finalizeTrigger] = findByTestID(tree, "composer-finalize-menu-trigger");
    expect(finalizeTrigger.props.disabled).toBeFalsy();
  });

  it("the notice's link navigates to company settings", async () => {
    mockCompany = null;
    const tree = await renderComposer({ mode: "create" });

    const [link] = findByTestID(tree, "composer-company-profile-incomplete-link");
    await act(async () => {
      link.props.onPress?.();
    });

    expect(mockPush).toHaveBeenCalledWith("/settings/company");
  });
});


describe("InvoiceComposer — one scrolling page", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockInvoices = [];
  });

  function texts(tree: TestRenderer.ReactTestRenderer) {
    return tree.root
      .findAll((n) => typeof n.props?.children === "string")
      .map((n) => n.props.children as string);
  }

  it("offers the contextual help link to the számla video on /invoices/new", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "help-link").length).toBeGreaterThan(0);
  });

  it.each([true, false])("renders every section on one page, with no stepper (desktop=%s)", async (desktop) => {
    mockUseIsDesktop.mockReturnValue(desktop);
    const tree = await renderComposer({ mode: "create" });

    for (const id of [
      "composer-type-switch",
      "composer-section-partner",
      "composer-section-dates",
      "composer-section-items",
      "composer-section-dispatch",
      "composer-more-settings",
      "composer-bottom-bar",
    ]) {
      expect(findByTestID(tree, id).length).toBeGreaterThan(0);
    }
    expect(findByTestID(tree, "composer-stepper")).toHaveLength(0);
    expect(findByTestID(tree, "composer-desktop-next")).toHaveLength(0);
    expect(findByTestID(tree, "composer-mobile-primary-action")).toHaveLength(0);
  });

  it("puts the sections in reading order", async () => {
    const tree = await renderComposer({ mode: "create" });
    const order = [
      "composer-action-bar",
      "composer-type-switch",
      "composer-section-partner",
      "composer-section-dates",
      "composer-section-items",
      "composer-section-dispatch",
      "composer-more-settings",
      "composer-bottom-bar",
    ];
    const json = JSON.stringify(tree.toJSON());
    const positions = order.map((id) => json.indexOf(`"testID":"${id}"`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("titles a new document 'Új bizonylat kiállítása' and a draft edit 'Piszkozat szerkesztése'", async () => {
    const created = await renderComposer({ mode: "create" });
    expect(texts(created)).toContain("invoices.newDocument");
    const edited = await renderComposer({
      mode: "edit",
      invoice: makeInvoice({ id: "d1", status: "draft", invoiceNumber: "" }),
    });
    expect(texts(edited)).toContain("composer.editTitle");
  });

  it("opens with the preview closed and the type switch showing the three existing types", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-live-preview")).toHaveLength(0);
    expect(findByTestID(tree, "composer-side-preview")).toHaveLength(0);
    expect(findByTestID(tree, "composer-open-preview").length).toBeGreaterThan(0);
    for (const type of ["invoice", "proforma", "advance"]) {
      expect(findByTestID(tree, `composer-type-${type}`).length).toBeGreaterThan(0);
    }
  });

  it("keeps 'További beállítások' closed by default and shows only language and notes when opened", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-notes")).toHaveLength(0);
    const [toggle] = findByTestID(tree, "composer-more-settings-toggle");
    expect(toggle.props["aria-expanded"]).toBe(false);

    await act(async () => {
      toggle.props.onPress?.();
    });
    expect(findByTestID(tree, "composer-notes").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-language").length).toBeGreaterThan(0);
    // fields the schema does not have must not appear
    const all = JSON.stringify(tree.toJSON()).toLowerCase();
    for (const forbidden of ["megrendel", "kedvezm", "ismétlődő", "recurring", "discount", "purchaseorder"]) {
      expect(all).not.toContain(forbidden);
    }
  });

  it("keeps the dates card closed by default and opens it with aria-expanded", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-terms-edit")).toHaveLength(0);
    const [toggle] = findByTestID(tree, "composer-terms-toggle");
    expect(toggle.props["aria-expanded"]).toBe(false);
    await act(async () => {
      toggle.props.onPress?.();
    });
    expect(findByTestID(tree, "composer-terms-edit").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-fulfillment-chips").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-deadline-chips").length).toBeGreaterThan(0);
  });

  it("offers the copy-from-invoice link when creating, not when editing a draft", async () => {
    const created = await renderComposer({ mode: "create" });
    expect(findByTestID(created, "composer-copy-from").length).toBeGreaterThan(0);
    const edited = await renderComposer({
      mode: "edit",
      invoice: makeInvoice({ id: "d1", status: "draft", invoiceNumber: "" }),
    });
    expect(findByTestID(edited, "composer-copy-from")).toHaveLength(0);
  });

  it("shows the NAV note unchanged for a számla and not for a díjbekérő", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(texts(tree)).toContain("invoices.fields.navSubmitHint");
    const [proforma] = findByTestID(tree, "composer-type-proforma");
    await act(async () => {
      proforma.props.onPress?.();
    });
    expect(texts(tree)).not.toContain("invoices.fields.navSubmitHint");
  });
});

describe("InvoiceComposer — type switch", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockInvoices = [];
  });

  it("lets a draft's type change", async () => {
    const tree = await renderComposer({
      mode: "edit",
      invoice: makeInvoice({ id: "inv-d", status: "draft", invoiceNumber: "", documentType: "invoice" }),
    });
    const radios = tree.root.findAll((n) => n.props.accessibilityRole === "radio" || n.props.role === "radio");
    expect(radios.length).toBeGreaterThan(0);
    expect(radios.every((radio) => !radio.props.disabled)).toBe(true);
  });

  it("is not rendered on the read-only (finalized) branch, where the type cannot change", async () => {
    const tree = await renderComposer({
      mode: "edit",
      invoice: makeInvoice({ id: "inv-1", status: "sent", documentType: "invoice" }),
    });
    expect(findByTestID(tree, "composer-type-switch")).toHaveLength(0);
  });
});

describe("InvoiceComposer — finalize is one click, sending is the secondary option", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockInvoices = [];
    mockApiFetch.mockImplementation(async () => ({}));
  });

  it("offers Piszkozat mentése and the finalize split button in the bottom bar", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-save-draft").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-action-finalize").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-finalize-menu-trigger").length).toBeGreaterThan(0);
  });

  it("opens the 'finalize and send' menu from the chevron only", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-action-finalize-send")).toHaveLength(0);
    const [trigger] = findByTestID(tree, "composer-finalize-menu-trigger");
    await act(async () => {
      trigger.props.onPress?.();
    });
    expect(findByTestID(tree, "composer-action-finalize-send").length).toBeGreaterThan(0);
  });

  it("reports a missing partner in the bottom bar when finalize is pressed", async () => {
    const tree = await renderComposer({ mode: "create" });
    const [finalize] = findByTestID(tree, "composer-action-finalize");
    await act(async () => {
      finalize.props.onPress?.();
      await Promise.resolve();
    });
    expect(findByTestID(tree, "composer-bottom-error").length).toBeGreaterThan(0);
    // Nothing is saved. A debounced company lookup left over from an earlier
    // test can still land here on a slow runner, so only it is tolerated.
    // The partner field's read-only suggestions fetch is not a save either.
    const nonSearchCalls = mockApiFetch.mock.calls.filter(
      ([url]) => !String(url).startsWith("/api/partners/search") && !String(url).startsWith("/api/clients/suggestions")
    );
    expect(nonSearchCalls).toHaveLength(0);
  });

  it("offers the finalize button when editing a draft", async () => {
    const tree = await renderComposer({
      mode: "edit",
      invoice: makeInvoice({ id: "inv-d", status: "draft", invoiceNumber: "", documentType: "invoice" }),
    });
    expect(findByTestID(tree, "composer-action-finalize").length).toBeGreaterThan(0);
  });

  it("disables the primary finalize button too when the company profile is incomplete", async () => {
    mockCompany = { id: "c1", userId: "u1", name: "Acme Kft.", createdAt: "", updatedAt: "" };
    const tree = await renderComposer({ mode: "create" });
    const [finalize] = findByTestID(tree, "composer-action-finalize");
    expect(finalize.props.disabled).toBe(true);
  });
});

describe("InvoiceComposer — partner suggestions prefill the usual settings", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockInvoices = [];
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/clients/suggestions")) {
        return {
          suggestions: [
            {
              partner: { clientId: null, name: "Régi Partner Kft.", taxNumber: "11111111-2-13", city: "Győr" },
              invoiceCount: 4,
              lastIssueDate: "2026-09-01",
              latestInvoiceId: "i1",
              usual: {
                currency: "HUF",
                paymentTermDays: 30,
                lineItems: [
                  { description: "Havi karbantartás", quantity: 1, unit: "hó", unitPrice: 50000, vatRate: 27, vatCategory: "normal" },
                ],
              },
            },
          ],
        };
      }
      return {};
    });
  });

  it("offers the top partners on focus, fills the partner on pick, and adds items only on 'Előző tételek betöltése'", async () => {
    const tree = await renderComposer({ mode: "create" });
    const [search] = findByTestID(tree, "composer-partner-search");
    await act(async () => {
      search.props.onFocus?.();
      await Promise.resolve();
    });
    const [row] = findByTestID(tree, "composer-partner-suggestion-0");
    await act(async () => {
      row.props.onPress();
      await Promise.resolve();
    });
    expect(JSON.stringify(tree.toJSON())).toContain("Régi Partner Kft.");
    // not silently added
    expect(JSON.stringify(tree.toJSON())).not.toContain("Havi karbantartás");

    const [load] = findByTestID(tree, "composer-load-previous-items");
    await act(async () => {
      load.props.onPress();
      await Promise.resolve();
    });
    expect(JSON.stringify(tree.toJSON())).toContain("Havi karbantartás");
    expect(findByTestID(tree, "composer-load-previous-items")).toHaveLength(0);
  });
});

describe("InvoiceComposer — saving a draft sends the same request body as before the redesign", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockInvoices = [];
  });

  it("passes the invoice payload built from the form to addOrUpdate, as status 'draft'", async () => {
    const invoice = makeInvoice({
      id: "inv-d",
      status: "draft",
      invoiceNumber: "",
      documentType: "invoice",
      clientName: "Zöld Energia Zrt.",
      clientTaxNumber: "23456789-2-13",
      clientZipCode: "6720",
      clientCity: "Szeged",
      clientAddress: "Fő utca 22.",
      clientCountry: "Magyarország",
      issueDate: "2026-11-03",
      fulfillmentDate: "2026-11-03",
      dueDate: "2026-11-11",
      paymentMethod: "transfer",
      language: "hu",
      notes: "Köszönjük",
      lineItems: [
        { id: "l1", description: "Oktatás", quantity: 1, unitPrice: 150000, vatRate: 27, vatCategory: "normal", unit: "nap" },
      ],
    });
    mockAddOrUpdate.mockResolvedValue(invoice);
    const tree = await renderComposer({ mode: "edit", invoice });

    const [saveDraft] = findByTestID(tree, "composer-save-draft");
    await act(async () => {
      saveDraft.props.onPress?.();
      // save() awaits a few async steps before addOrUpdate. Flush microtasks
      // until it is called (no timers: the partner step's debounced company
      // search must not get a chance to fire and trip the apiFetch check below).
      for (let i = 0; i < 50 && mockAddOrUpdate.mock.calls.length === 0; i++) {
        await Promise.resolve();
      }
    });

    expect(mockAddOrUpdate).toHaveBeenCalledTimes(1);
    const payload = mockAddOrUpdate.mock.calls[0][0];
    expect(payload).toMatchObject({
      id: "inv-d",
      invoiceNumber: "",
      documentType: "invoice",
      clientName: "Zöld Energia Zrt.",
      clientTaxNumber: "23456789-2-13",
      clientZipCode: "6720",
      clientCity: "Szeged",
      clientAddress: "Fő utca 22.",
      clientCountry: "Magyarország",
      issueDate: "2026-11-03",
      fulfillmentDate: "2026-11-03",
      dueDate: "2026-11-11",
      status: "draft",
      currency: "HUF",
      notes: "Köszönjük",
      paymentMethod: "transfer",
      language: "hu",
    });
    expect(payload.lineItems).toEqual(invoice.lineItems);
    // nothing about sending or NAV is called for a draft
    // (the partner field's debounced registry search and client suggestions may fire on a
    // slow runner; they are read-only lookups, unrelated to saving)
    expect(
      mockApiFetch.mock.calls.filter(
        ([path]) => !/^\/api\/(partners\/search|clients\/suggestions|invoices\/open-advances\?)/.test(String(path)),
      ),
    ).toEqual([]);
  });
});

describe("InvoiceComposer — PDF / table view switch", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSaveCompany.mockResolvedValue({});
    mockCompany = COMPLETE_COMPANY;
    mockInvoices = [];
  });
  afterAll(() => {
    mockCompany = COMPLETE_COMPANY;
  });

  const press = async (tree: TestRenderer.ReactTestRenderer, testID: string) =>
    act(async () => {
      tree.root.findAll((n) => n.props?.testID === testID && typeof n.props.onPress === "function")[0].props.onPress();
      await Promise.resolve();
    });

  it("a new user (no stored view) opens in the PDF view", async () => {
    mockCompany = { ...COMPLETE_COMPANY, defaultComposerView: undefined };
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-pdf-view").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-section-items")).toHaveLength(0);
    // the PDF view replaces the side preview and its button
    expect(findByTestID(tree, "composer-open-preview")).toHaveLength(0);
  });

  it("opens in the table view when that is the stored default", async () => {
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-pdf-view")).toHaveLength(0);
    expect(findByTestID(tree, "composer-section-items").length).toBeGreaterThan(0);
    // the table view renders its lines as the compact table
    expect(findByTestID(tree, "composer-view-switch").length).toBeGreaterThan(0);
  });

  it("the switch changes the body, persists the same field and keeps entered data", async () => {
    mockCompany = { ...COMPLETE_COMPANY, defaultComposerView: undefined };
    const tree = await renderComposer({ mode: "create" });
    await press(tree, "composer-view-table");
    expect(findByTestID(tree, "composer-pdf-view")).toHaveLength(0);
    expect(findByTestID(tree, "composer-section-items").length).toBeGreaterThan(0);
    expect(mockSaveCompany).toHaveBeenCalledWith({ name: "Acme Kft.", defaultComposerView: "table" });
    await press(tree, "composer-view-pdf");
    expect(findByTestID(tree, "composer-pdf-view").length).toBeGreaterThan(0);
    expect(mockSaveCompany).toHaveBeenLastCalledWith({ name: "Acme Kft.", defaultComposerView: "pdf" });
  });

  it("a failing save keeps the chosen view", async () => {
    mockCompany = { ...COMPLETE_COMPANY, defaultComposerView: undefined };
    mockSaveCompany.mockRejectedValue(new Error("offline"));
    const tree = await renderComposer({ mode: "create" });
    await press(tree, "composer-view-table");
    expect(findByTestID(tree, "composer-section-items").length).toBeGreaterThan(0);
  });

  it("a failed Kiállítás in the PDF view marks the regions and says how many to fix", async () => {
    mockCompany = { ...COMPLETE_COMPANY, defaultComposerView: undefined };
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-missing-chip").length).toBeGreaterThan(0);
    await press(tree, "composer-action-finalize");
    expect(JSON.stringify(tree.toJSON())).toContain('composer.todo.fixCount');
    const buyer = tree.root.findAll((n) => n.props?.testID === "composer-region-buyer" && n.props.accessibilityLabel)[0];
    expect(buyer.props.accessibilityLabel).toContain("composer.region.state.error");
  });

  it("the missing-count chip is a button that jumps to the first missing region", async () => {
    mockCompany = { ...COMPLETE_COMPANY, defaultComposerView: undefined };
    const tree = await renderComposer({ mode: "create" });
    const chip = tree.root.findAll((n) => n.props?.testID === "composer-missing-chip" && typeof n.props.onPress === "function");
    expect(chip.length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-editor-popover")).toHaveLength(0);
    await press(tree, "composer-missing-chip");
    expect(findByTestID(tree, "composer-editor-popover").length).toBeGreaterThan(0);
  });

  it("an AAM company's bottom bar shows only the total", async () => {
    mockCompany = { ...COMPLETE_COMPANY, vatExempt: true };
    const tree = await renderComposer({ mode: "create" });
    const labels = (findByTestID(tree, "composer-bottom-totals")[0].findAllByType("Text") as TestRenderer.ReactTestInstance[]).map(
      (n) => n.children.join("")
    );
    expect(labels).toContain("invoices.totals.grossTotal");
    expect(labels).not.toContain("invoices.totals.netTotal");
  });
});

describe("InvoiceComposer — monthly plan limit (subscription)", () => {
  const limitStatus = (used: number, over: Record<string, unknown> = {}) => ({
    enforcement: true,
    canManage: true,
    usage: { documents: { used, limit: 15 } },
    periodResetsAt: "2027-01-01T00:00:00.000Z",
    ...over,
  });
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockUseIsDesktop.mockReturnValue(true);
    mockBillingStatus = null;
  });
  afterAll(() => {
    mockBillingStatus = null;
  });

  it("shows nothing and keeps finalize enabled when enforcement is off or usage is low", async () => {
    mockBillingStatus = limitStatus(3);
    let tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-usage-chip")).toHaveLength(0);
    expect(findByTestID(tree, "composer-plan-limit-notice")).toHaveLength(0);
    mockBillingStatus = limitStatus(99, { enforcement: false });
    tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-usage-chip")).toHaveLength(0);
    expect(findByTestID(tree, "composer-plan-limit-notice")).toHaveLength(0);
    expect(findByTestID(tree, "composer-action-finalize")[0].props.disabled).toBeFalsy();
  });

  it("shows the usage chip near the limit (E1)", async () => {
    mockBillingStatus = limitStatus(12);
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-usage-chip").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-plan-limit-notice")).toHaveLength(0);
  });

  it("at the limit: warns, disables issuing, keeps 'Mentés piszkozatként' enabled (E2)", async () => {
    mockBillingStatus = limitStatus(15);
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-plan-limit-notice").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-plan-limit-compare").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-action-finalize")[0].props.disabled).toBe(true);
    expect(findByTestID(tree, "composer-finalize-menu-trigger")[0].props.disabled).toBe(true);
    expect(findByTestID(tree, "composer-save-draft")[0].props.disabled).toBeFalsy();
  });

  it("the disabled Kiállítás points at its visible reason for assistive tech", async () => {
    mockBillingStatus = limitStatus(15);
    const tree = await renderComposer({ mode: "create" });
    const finalize = findByTestID(tree, "composer-action-finalize")[0];
    expect(finalize.props.accessibilityHint).toBe("subscription.composer.issueDisabled");
    expect(finalize.props["aria-describedby"]).toBe("composer-issue-disabled-reason");
    expect(findByTestID(tree, "composer-issue-disabled-reason").length).toBeGreaterThan(0);
  });

  it("for a read-only role the notice has no upgrade button", async () => {
    mockBillingStatus = limitStatus(15, { canManage: false });
    const tree = await renderComposer({ mode: "create" });
    expect(findByTestID(tree, "composer-plan-limit-notice").length).toBeGreaterThan(0);
    expect(findByTestID(tree, "composer-plan-limit-compare")).toHaveLength(0);
  });

  it("never blocks a helyesbítő draft, even over the limit", async () => {
    mockBillingStatus = limitStatus(40);
    const invoice = makeInvoice({ id: "mod-1", documentType: "modify", status: "draft", invoiceNumber: "" });
    const tree = await renderComposer({ mode: "edit", invoice });
    expect(findByTestID(tree, "composer-plan-limit-notice")).toHaveLength(0);
    expect(findByTestID(tree, "composer-action-finalize")[0].props.disabled).toBeFalsy();
  });

  it("storno and helyesbítő stay available on a finalized invoice over the limit", async () => {
    mockBillingStatus = limitStatus(40);
    const invoice = makeInvoice({ id: "inv-1", documentType: "invoice", status: "sent" });
    const tree = await renderComposer({ mode: "edit", invoice });
    expect(findByTestID(tree, "composer-readonly-storno")[0].props.disabled).toBeFalsy();
    expect(findByTestID(tree, "composer-readonly-correction")[0].props.disabled).toBeFalsy();
  });
});

describe("InvoiceComposer - draft created from a recurring invoice", () => {
  const origin = { periodDate: "2026-11-30", templateId: "t1" };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCompany = COMPLETE_COMPANY;
    mockUseIsDesktop.mockReturnValue(true);
  });

  it("shows the period banner and blocks finalizing while the fulfilment date is empty", async () => {
    const invoice = makeInvoice({ id: "d1", status: "draft", fulfillmentDate: undefined, recurringOrigin: origin });
    const tree = await renderComposer({ mode: "edit", invoice });

    expect(findByTestID(tree, "composer-recurring-banner").length).toBeGreaterThan(0);
    const [trigger] = findByTestID(tree, "composer-finalize-menu-trigger");
    expect(trigger.props.disabled).toBe(true);
    const [saveDraft] = findByTestID(tree, "composer-save-draft");
    expect(saveDraft.props.disabled).toBeFalsy();
  });

  it("unblocks finalizing once the fulfilment date is on the draft", async () => {
    const invoice = makeInvoice({ id: "d1", status: "draft", fulfillmentDate: "2026-11-30", recurringOrigin: origin });
    const tree = await renderComposer({ mode: "edit", invoice });

    expect(findByTestID(tree, "composer-recurring-banner").length).toBeGreaterThan(0);
    const [trigger] = findByTestID(tree, "composer-finalize-menu-trigger");
    expect(trigger.props.disabled).toBeFalsy();
  });

  it("shows no banner for an ordinary draft", async () => {
    const invoice = makeInvoice({ id: "d2", status: "draft" });
    const tree = await renderComposer({ mode: "edit", invoice });
    expect(findByTestID(tree, "composer-recurring-banner")).toHaveLength(0);
  });
});
