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
jest.mock("@/components/ui/spinner", () => {
  const { View } = require("react-native");
  return { Spinner: View };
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
        remoteGroups={props.remoteGroups}
        remoteStatus={props.remoteStatus}
        retryAfterSeconds={props.retryAfterSeconds}
        onRetryRemote={props.onRetryRemote}
        onSelectHit={props.onSelectHit}
        onSearchFocus={props.onSearchFocus}
        onSearchBlur={props.onSearchBlur}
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

describe("PartnerPicker — unified remote search", () => {
  const dirHit = { source: "directory" as const, key: "directory:23456789", name: "Zöld Energia Zrt.", taxNumber: "23456789-2-13", city: "Szeged", zipCode: "6720", address: "Kossuth tér 1.", country: "HU" };
  const navHit = { source: "nav" as const, key: "nav:34567890", name: "Zöldség Kft.", taxNumber: "34567890-2-41", city: "Pécs", zipCode: "7621", address: "Fő utca 3.", country: "HU" };
  const evHit = {
    source: "nav" as const,
    key: "nav:45678901",
    name: "Zöld Ede e.v.",
    taxNumber: "45678901-1-41",
    city: "Győr",
    country: "HU",
    soleProprietor: true as const,
    addressHidden: true as const,
    pickToken: "tok-1",
  };
  const group = (source: "network" | "directory" | "nav", ...hits: unknown[]) => ({ source, hits }) as never;
  const text = (tree: TestRenderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());
  const ownClient: Client = { id: "c1", userId: "u", name: "Zöld Saját Kft.", createdAt: "", updatedAt: "" };

  function focusAndGet(props: Partial<React.ComponentProps<typeof PartnerPicker>>) {
    const r = render({ value: "zöld", remoteStatus: "ready", ...props });
    act(() => {
      findByTestId(r.tree.root, "composer-partner-search").props.onFocus?.();
    });
    return r;
  }
  const press = (tree: TestRenderer.ReactTestRenderer, key: string) =>
    act(() => {
      findByTestId(tree.root, "composer-partner-search").props.onKeyPress?.({ nativeEvent: { key }, preventDefault: jest.fn() });
    });
  const options = (tree: TestRenderer.ReactTestRenderer) =>
    tree.root.findAll((n) => typeof n.type === "string" && n.props?.role === "option");

  it("renders the groups in the fixed order with headers; empty groups are absent (test 37)", () => {
    const { tree } = focusAndGet({ clients: [ownClient], remoteGroups: [group("directory", dirHit), group("nav", navHit)] });
    const t = text(tree);
    const own = t.indexOf("invoices.partnerSearch.groupOwn");
    const dir = t.indexOf("invoices.partnerSearch.groupDirectory");
    const nav = t.indexOf('invoices.partnerSearch.groupNav"');
    expect(own).toBeGreaterThan(-1);
    expect(dir).toBeGreaterThan(own);
    expect(nav).toBeGreaterThan(dir);
    expect(t).not.toContain("invoices.partnerSearch.groupNetwork");
    expect(t).toContain("invoices.partnerSearch.groupNavNote");
    // "+ Új partner" is always last
    const opts = options(tree);
    expect(opts[opts.length - 1].props.testID).toBe("composer-partner-new");
  });

  it("marks each group with role=group labelled by its header", () => {
    const { tree } = focusAndGet({ remoteGroups: [group("directory", dirHit)] });
    const groups = tree.root.findAll((n) => n.props?.role === "group");
    expect(groups.length).toBeGreaterThan(0);
    const labelledBy = groups[0].props["aria-labelledby"];
    expect(tree.root.findAll((n) => n.props?.nativeID === labelledBy).length).toBeGreaterThan(0);
  });

  it("picks a hit through onSelectHit", () => {
    const onSelectHit = jest.fn();
    const { tree } = focusAndGet({ remoteGroups: [group("directory", dirHit)], onSelectHit });
    act(() => {
      findByTestId(tree.root, "composer-partner-hit-directory:23456789").props.onPress();
    });
    expect(onSelectHit).toHaveBeenCalledWith(dirHit);
  });

  it("does not offer a hit that is already a saved partner (same törzsszám)", () => {
    const clients = [{ id: "c1", userId: "u", name: "Zöld Energia Zrt.", taxNumber: "23456789-2-13", createdAt: "", updatedAt: "" }];
    const { tree } = focusAndGet({ clients, remoteGroups: [group("directory", dirHit)], onSelectHit: jest.fn() });
    expect(findByTestId(tree.root, "composer-partner-hit-directory:23456789")).toBeUndefined();
    expect(text(tree)).not.toContain("invoices.partnerSearch.groupDirectory");
  });

  it("keeps a registry hit without adószám and says the number is missing", () => {
    const registry = { ...dirHit, key: "registry:1", taxNumber: "" };
    const { tree } = focusAndGet({ remoteGroups: [group("directory", registry)], onSelectHit: jest.fn() });
    expect(text(tree)).toContain("invoices.composer.companyTaxNumberMissing");
  });

  it("an EV hit shows the city and the lock line, never the address; picking shows a spinner until resolved (test 40)", async () => {
    let finish!: () => void;
    const onSelectHit = jest.fn(() => new Promise<void>((r) => (finish = r)));
    const { tree } = focusAndGet({ remoteGroups: [group("nav", evHit)], onSelectHit });
    const t = text(tree);
    expect(t).toContain("Győr");
    expect(t).toContain("invoices.partnerSearch.addressAfterPick");
    expect(t).not.toContain("Magán");
    const row = findByTestId(tree.root, "composer-partner-hit-nav:45678901");
    expect(row.props.accessibilityLabel).toContain("Győr");
    expect(row.props.accessibilityLabel).toContain("invoices.partnerSearch.addressAfterPick");

    await act(async () => {
      row.props.onPress();
    });
    expect(onSelectHit).toHaveBeenCalledWith(evHit);
    expect(findByTestId(tree.root, "composer-partner-hit-spinner")).toBeTruthy();
    expect(findByTestId(tree.root, "composer-partner-hit-nav:45678901").props["aria-busy"]).toBe(true);

    await act(async () => {
      finish();
    });
    // resolved: the list closes
    expect(findByTestId(tree.root, "composer-partner-hit-nav:45678901")).toBeUndefined();
  });

  it("shows skeleton rows for the remote groups while loading, with own results already visible", () => {
    const { tree } = focusAndGet({ clients: [ownClient], remoteStatus: "loading" });
    expect(findByTestId(tree.root, "composer-partner-option-c1")).toBeTruthy();
    expect(tree.root.findAll((n) => n.props?.testID === "composer-partner-skeleton").length).toBeGreaterThan(0);
    expect(text(tree)).toContain("invoices.composer.companySearching");
  });

  it("empty field: recent partners plus the 3-character hint, no '+ Új partner' row", () => {
    const clients = makeClients(2);
    const { tree } = render({ clients, recentClients: clients, value: "" });
    act(() => {
      findByTestId(tree.root, "composer-partner-search").props.onFocus?.();
    });
    const t = text(tree);
    expect(t).toContain("invoices.composer.recentPartners");
    expect(t).toContain("invoices.partnerSearch.minCharsHint");
    expect(t).toContain("invoices.partnerSearch.taxNumberHint");
    expect(findByTestId(tree.root, "composer-partner-new")).toBeUndefined();
  });

  it("1-2 characters: own partners only, with how many more characters unlock the other sources", () => {
    const { tree } = focusAndGet({ clients: makeClients(3), value: "pa", remoteStatus: "idle", remoteGroups: [] });
    const t = text(tree);
    expect(findByTestId(tree.root, "composer-partner-option-client-1")).toBeTruthy();
    expect(t).toContain("invoices.partnerSearch.oneMoreChar");
    expect(t).not.toContain("invoices.composer.companySearching");
    expect(tree.root.findAll((n) => n.props?.testID === "composer-partner-skeleton")).toHaveLength(0);
  });

  it("no results anywhere: says so and still offers '+ Új partner'", () => {
    const { tree } = focusAndGet({ value: "qqqq", remoteGroups: [] });
    const t = text(tree);
    expect(t).toContain("invoices.partnerSearch.noResultsTitle");
    expect(t).toContain("invoices.partnerSearch.noResultsBody");
    expect(findByTestId(tree.root, "composer-partner-new")).toBeTruthy();
  });

  it("rate limited: own partners stay usable and the hint names the wait (test 41)", () => {
    const onSelect = jest.fn();
    const { tree } = focusAndGet({ clients: [ownClient], onSelect, remoteStatus: "rate_limited", retryAfterSeconds: 42 });
    expect(text(tree)).toContain("invoices.partnerSearch.rateLimited");
    act(() => {
      findByTestId(tree.root, "composer-partner-option-c1").props.onPress();
    });
    expect(onSelect).toHaveBeenCalledWith(ownClient);
  });

  it("remote error: own partners stay usable, a retry button runs the search again (test 41)", () => {
    const onRetryRemote = jest.fn();
    const { tree } = focusAndGet({ clients: [ownClient], remoteStatus: "error", onRetryRemote });
    expect(text(tree)).toContain("invoices.partnerSearch.remoteError");
    expect(findByTestId(tree.root, "composer-partner-option-c1")).toBeTruthy();
    act(() => {
      findByTestId(tree.root, "composer-partner-retry").props.onPress();
    });
    expect(onRetryRemote).toHaveBeenCalledTimes(1);
  });

  it("arrow keys skip headers and hints, aria-activedescendant follows, Enter picks, Escape closes (test 39)", () => {
    const onSelectHit = jest.fn();
    const { tree } = focusAndGet({ clients: [ownClient], remoteGroups: [group("directory", dirHit), group("nav", navHit)], onSelectHit });
    const active = () => findByTestId(tree.root, "composer-partner-search").props["aria-activedescendant"];
    press(tree, "ArrowDown");
    expect(active()).toBe("composer-partner-option-0");
    press(tree, "ArrowDown");
    expect(active()).toBe("composer-partner-option-1");
    // the id points at a real option, never at a header
    expect(tree.root.findAll((n) => typeof n.type === "string" && n.props?.nativeID === active() && n.props?.role === "option")).toHaveLength(1);
    press(tree, "End");
    expect(active()).toBe(`composer-partner-option-${options(tree).length - 1}`);
    press(tree, "Home");
    expect(active()).toBe("composer-partner-option-0");
    press(tree, "ArrowDown");
    press(tree, "Enter");
    expect(onSelectHit).toHaveBeenCalledWith(dirHit);

    act(() => {
      findByTestId(tree.root, "composer-partner-search").props.onFocus?.();
    });
    press(tree, "Escape");
    expect(findByTestId(tree.root, "composer-partner-search").props["aria-expanded"]).toBe(false);
  });

  it("announces results in one polite live region", () => {
    const { tree } = focusAndGet({ remoteGroups: [group("directory", dirHit), group("nav", navHit)] });
    const live = tree.root.findAll((n) => typeof n.type === "string" && n.props?.role === "status");
    expect(live).toHaveLength(1);
    expect(live[0].props["aria-live"]).toBe("polite");
    const spoken = live[0].findAll((n) => typeof n.children?.[0] === "string").map((n) => n.children[0]);
    expect(spoken).toContain("invoices.partnerSearch.announceResults");
  });

  it("tells the search hook about focus and blur so remote hits are dropped on blur", () => {
    jest.useFakeTimers();
    const onSearchFocus = jest.fn();
    const onSearchBlur = jest.fn();
    const { tree } = render({ value: "zöld", onSearchFocus, onSearchBlur });
    act(() => {
      findByTestId(tree.root, "composer-partner-search").props.onFocus?.();
    });
    expect(onSearchFocus).toHaveBeenCalled();
    act(() => {
      findByTestId(tree.root, "composer-partner-search").props.onBlur?.();
      jest.advanceTimersByTime(200);
    });
    expect(onSearchBlur).toHaveBeenCalled();
    jest.useRealTimers();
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
