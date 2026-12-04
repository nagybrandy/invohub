// components/invoices/composer/PartnerPicker.test.tsx
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { PartnerPicker } from "@/components/invoices/composer/PartnerPicker";
import type { Client } from "@/lib/clients/service";

jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ foreground: "#000", muted: "#666", primary: "#4f46e5" }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/input", () => {
  const ReactLib = require("react");
  const { TextInput } = require("react-native");
  return {
    Input: ({ children }: { children?: ReactLib.ReactNode }) => children ?? null,
    InputField: ReactLib.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      ReactLib.createElement(TextInput, { ref, ...props })
    ),
  };
});

const t = (key: string) => key;

function makeClients(count: number): Client[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `client-${i + 1}`,
    userId: "u1",
    name: `Partner ${i + 1} Kft.`,
    taxNumber: `1000000${i}-1-23`,
    createdAt: "",
    updatedAt: "",
  }));
}

function render(props: Partial<React.ComponentProps<typeof PartnerPicker>> = {}) {
  const onChangeText = props.onChangeText ?? jest.fn();
  const onSelect = props.onSelect ?? jest.fn();
  const onCreateNew = props.onCreateNew ?? jest.fn();
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <PartnerPicker
        clients={props.clients ?? []}
        recentClients={props.recentClients ?? []}
        value={props.value ?? ""}
        onChangeText={onChangeText}
        onSelect={onSelect}
        onCreateNew={onCreateNew}
        companyResults={props.companyResults}
        companyLoading={props.companyLoading}
        onSelectCompany={props.onSelectCompany}
        suggestions={props.suggestions}
        onSelectSuggestion={props.onSelectSuggestion}
        error={props.error}
        t={t}
      />
    );
  });
  return { tree: tree!, onChangeText, onSelect, onCreateNew };
}

function findByTestId(root: TestRenderer.ReactTestInstance, testID: string) {
  return root.findAll((node) => node.props?.testID === testID)[0];
}

describe("PartnerPicker (INV-18)", () => {
  it("finds a partner beyond the old 8-result cap by typing", () => {
    const clients = makeClients(12);
    const { tree } = render({ clients, value: "Partner 12" });

    const input = findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input.props.onFocus?.();
    });

    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("Partner 12 Kft.");
  });

  it("filters over the full client list, not just the first 8", () => {
    const clients = makeClients(12);
    const { tree, onSelect } = render({ clients, value: "100000011" }); // client-12's tax number

    const input = findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input.props.onFocus?.();
    });

    const option = findByTestId(tree.root, "composer-partner-option-client-12");
    expect(option).toBeTruthy();

    act(() => {
      option.props.onPress?.();
    });
    expect(onSelect).toHaveBeenCalledWith(clients[11]);
  });

  it("closes the list after a row is pressed even though the input keeps focus, and reopens on typing", () => {
    const clients = makeClients(2);
    const { tree, onChangeText } = render({ clients, value: "Partner" });
    const input = () => findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input().props.onFocus?.();
    });
    act(() => {
      findByTestId(tree.root, "composer-partner-option-client-1").props.onPress?.();
    });
    expect(JSON.stringify(tree.toJSON())).not.toContain("Partner 1 Kft.");

    act(() => {
      input().props.onChangeText?.("Partner 2");
    });
    expect(onChangeText).toHaveBeenCalledWith("Partner 2");
    expect(JSON.stringify(tree.toJSON())).toContain("Partner 1 Kft.");
  });

  it("offers '+ Új partner: „…”' as the last row and takes the typed text as the new partner's name", async () => {
    const { tree, onCreateNew } = render({ clients: makeClients(2), value: "new co" });
    const input = findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input.props.onFocus?.();
    });

    const addRow = findByTestId(tree.root, "composer-partner-new");
    expect(addRow).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain("composer.partnerNew");

    await act(async () => {
      await addRow.props.onPress?.();
    });

    // the rest (e-mail, tax number, address) is typed into the partner details card
    expect(onCreateNew).toHaveBeenCalledWith({
      name: "new co",
      email: "",
      taxNumber: "",
      zip: "",
      city: "",
      address: "",
    });
  });

  it("highlights the typed match in bold inside the partner's name", () => {
    const clients: Client[] = [
      { id: "z1", userId: "u", name: "Zöld Energia Zrt.", taxNumber: "23456789-2-13", city: "Szeged", createdAt: "", updatedAt: "" },
    ];
    const { tree } = render({ clients, value: "zö" });
    act(() => {
      findByTestId(tree.root, "composer-partner-search").props.onFocus?.();
    });
    const bold = tree.root.findAll(
      (n) => typeof n.props?.className === "string" && n.props.className.includes("font-bold") && n.props.children === "Zö"
    );
    expect(bold.length).toBeGreaterThan(0);
    // the city sits at the right of the row
    expect(JSON.stringify(tree.toJSON())).toContain("Szeged");
  });

  it("moves through the list with the arrow keys and picks with Enter; Escape closes it", () => {
    const clients = makeClients(3);
    const { tree, onSelect } = render({ clients, value: "Partner" });
    const input = findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input.props.onFocus?.();
    });

    const press = (key: string) =>
      act(() => {
        findByTestId(tree.root, "composer-partner-search").props.onKeyPress?.({ nativeEvent: { key }, preventDefault: jest.fn() });
      });

    press("ArrowDown");
    press("ArrowDown");
    expect(findByTestId(tree.root, "composer-partner-search").props["aria-activedescendant"]).toBe("composer-partner-option-1");
    press("Enter");
    expect(onSelect).toHaveBeenCalledWith(clients[1]);

    // reopened by focusing again, then closed with Escape
    act(() => {
      findByTestId(tree.root, "composer-partner-search").props.onFocus?.();
    });
    press("Escape");
    expect(findByTestId(tree.root, "composer-partner-search").props["aria-expanded"]).toBe(false);
  });

  it("shows recent partners as chips when the field is empty and focused", () => {
    const clients = makeClients(4);
    const { tree } = render({ clients, recentClients: clients, value: "" });
    const input = findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input.props.onFocus?.();
    });
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("invoices.composer.recentPartners");
  });
});

describe("PartnerPicker — combobox semantics", () => {
  it("turns off browser autofill so Chrome's saved-address popup never covers the partner list", () => {
    const { tree } = render({ clients: makeClients(2) });
    const input = findByTestId(tree.root, "composer-partner-search");
    expect(input.props.autoComplete).toBe("off");
    expect(input.props.importantForAutofill).toBe("no");
  });

  it("exposes the result list as a listbox of options", () => {
    const clients = makeClients(3);
    const { tree } = render({ clients, value: "Partner" });

    const input = findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input.props.onFocus?.();
    });

    expect(input.props.role).toBe("combobox");
    expect(input.props["aria-expanded"]).toBe(true);

    const listbox = tree.root.findAll((n) => n.props?.role === "listbox");
    expect(listbox.length).toBeGreaterThan(0);

    const options = tree.root.findAll((n) => n.props?.role === "option");
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].props.accessibilityRole).toBe("button");
  });

  it("gives every result row a 44px tap target", () => {
    const clients = makeClients(3);
    const { tree } = render({ clients, value: "Partner" });

    const input = findByTestId(tree.root, "composer-partner-search");
    act(() => {
      input.props.onFocus?.();
    });

    const options = tree.root.findAll((n) => n.props?.role === "option");
    options.forEach((o) => expect(String(o.props.className)).toMatch(/min-h-11/));
  });

  it("marks the list collapsed when nothing is showing", () => {
    const { tree } = render({ clients: makeClients(3), value: "" });
    const input = findByTestId(tree.root, "composer-partner-search");

    expect(input.props["aria-expanded"]).toBe(false);
  });
});

describe("PartnerPicker — Hungarian company search", () => {
  const hit = { source: "nav" as const, name: "Zöld Energia Zrt.", taxNumber: "23456789-2-13", city: "Szeged", zipCode: "6720", country: "HU" };

  function focusAndGet(props: Partial<React.ComponentProps<typeof PartnerPicker>>) {
    const r = render({ value: "zöld", ...props });
    act(() => {
      findByTestId(r.tree.root, "composer-partner-search").props.onFocus?.();
    });
    return r;
  }

  it("offers company hits under the saved partners and picks one", () => {
    const onSelectCompany = jest.fn();
    const { tree } = focusAndGet({ companyResults: [hit], onSelectCompany });
    expect(JSON.stringify(tree.toJSON())).toContain("invoices.composer.hungarianCompanies");
    const row = tree.root.findAll((n) => n.props?.accessibilityLabel === "Zöld Energia Zrt." && typeof n.props.onPress === "function")[0];
    act(() => row.props.onPress());
    expect(onSelectCompany).toHaveBeenCalledWith(hit);
  });

  it("does not offer a company that is already a saved partner (same törzsszám)", () => {
    const clients = [{ id: "c1", userId: "u", name: "Zöld Energia Zrt.", taxNumber: "23456789-2-13", createdAt: "", updatedAt: "" }];
    const { tree } = focusAndGet({ clients, companyResults: [hit], onSelectCompany: jest.fn() });
    expect(JSON.stringify(tree.toJSON())).not.toContain("invoices.composer.hungarianCompanies");
  });

  it("keeps a registry hit without adószám and says the number is missing", () => {
    const registry = { ...hit, source: "registry" as const, taxNumber: "", registrationNumber: "01-10-1" };
    const { tree } = focusAndGet({ companyResults: [registry], onSelectCompany: jest.fn() });
    expect(JSON.stringify(tree.toJSON())).toContain("invoices.composer.companyTaxNumberMissing");
  });

  it("shows a searching hint while the search is in flight", () => {
    const { tree } = focusAndGet({ companyResults: [], companyLoading: true, onSelectCompany: jest.fn() });
    expect(JSON.stringify(tree.toJSON())).toContain("invoices.composer.companySearching");
  });
});

describe("PartnerPicker — partners already invoiced (suggestions)", () => {
  const suggestion = (name: string, clientId: string | null, over: Record<string, unknown> = {}) => ({
    partner: { clientId, name, taxNumber: "11111111-1-11", city: "Győr" },
    invoiceCount: 2,
    lastIssueDate: "2026-10-01",
    latestInvoiceId: "i",
    usual: { currency: "EUR", paymentTermDays: 15, lineItems: [] },
    ...over,
  });
  function focus(props: Partial<React.ComponentProps<typeof PartnerPicker>>) {
    const r = render(props);
    act(() => {
      findByTestId(r.tree.root, "composer-partner-search").props.onFocus?.();
    });
    return r;
  }

  it("shows the top suggestions on focus with an empty field, instead of the plain recent list", () => {
    const onSelectSuggestion = jest.fn();
    const clients = makeClients(2);
    const { tree } = focus({
      clients,
      recentClients: clients,
      suggestions: [suggestion("Acme Kft.", "x1"), suggestion("Beta Bt.", null)],
      onSelectSuggestion,
    });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain("Acme Kft.");
    expect(text).toContain("EUR");
    expect(text).toContain("invoices.composer.partnerSuggestionTerm");
    expect(text).not.toContain("Partner 1 Kft.");
  });

  it("picking a suggestion calls onSelectSuggestion with the whole suggestion (not onSelect)", () => {
    const onSelectSuggestion = jest.fn();
    const onSelect = jest.fn();
    const s = suggestion("Acme Kft.", "x1");
    const { tree } = focus({ suggestions: [s], onSelectSuggestion, onSelect });
    act(() => {
      findByTestId(tree.root, "composer-partner-suggestion-0").props.onPress();
    });
    expect(onSelectSuggestion).toHaveBeenCalledWith(s);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("closes the list after a suggestion is picked", () => {
    const { tree } = focus({ suggestions: [suggestion("Acme Kft.", "x1")], onSelectSuggestion: jest.fn() });
    act(() => {
      findByTestId(tree.root, "composer-partner-suggestion-0").props.onPress();
    });
    expect(findByTestId(tree.root, "composer-partner-suggestion-0")).toBeUndefined();
  });

  it("while typing, lists suggestions first and does not repeat the same saved partner", () => {
    const clients: Client[] = [
      { id: "x1", userId: "u", name: "Acme Kft.", createdAt: "", updatedAt: "" },
      { id: "x2", userId: "u", name: "Acme Másik Zrt.", createdAt: "", updatedAt: "" },
    ];
    const { tree } = focus({
      clients,
      value: "acme",
      suggestions: [suggestion("Acme Kft.", "x1")],
      onSelectSuggestion: jest.fn(),
    });
    expect(findByTestId(tree.root, "composer-partner-suggestion-0")).toBeTruthy();
    expect(findByTestId(tree.root, "composer-partner-option-x1")).toBeUndefined();
    expect(findByTestId(tree.root, "composer-partner-option-x2")).toBeTruthy();
  });

  it("gives a suggestion row room for two lines: min height, no fixed height, never shrunk", () => {
    const { tree } = focus({ suggestions: [suggestion("Acme Kft.", "x1")], onSelectSuggestion: jest.fn() });
    const cls = String(findByTestId(tree.root, "composer-partner-suggestion-0").props.className);
    expect(cls).toContain("min-h-11");
    expect(cls).toContain("shrink-0");
    expect(cls).not.toMatch(/(^|\s)h-/);
    expect(JSON.stringify(tree.toJSON())).toContain("leading-4");
  });

  it("ignores suggestions when no handler is given (edit mode)", () => {
    const { tree } = focus({ suggestions: [suggestion("Acme Kft.", "x1")], value: "acme" });
    expect(findByTestId(tree.root, "composer-partner-suggestion-0")).toBeUndefined();
  });
});
