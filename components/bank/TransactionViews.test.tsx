import TestRenderer, { act } from "react-test-renderer";
import { TransactionList } from "@/components/bank/TransactionList";
import { TransactionDetailPanel } from "@/components/bank/TransactionDetailPanel";
import { ImportFeedback } from "@/components/bank/ImportFeedback";
import type { BankCandidate, BankTransactionDetail, TxRow } from "@/lib/bank/client-types";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#666", destructive: "#d00", ok: "#0a0", warn: "#a60" }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/card", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/pressable", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/layout/StateView", () => {
  const { Text, Pressable } = require("react-native");
  return {
    StateView: ({ kind, title, onRetry }: { kind: string; title?: string; onRetry?: () => void }) => (
      <Pressable testID={`state-${kind}`} onPress={onRetry}>
        <Text>{`${kind}:${title ?? ""}`}</Text>
      </Pressable>
    ),
  };
});
jest.mock("@/components/ui/confirm-dialog", () => {
  const { Pressable } = require("react-native");
  return {
    ConfirmDialog: ({ open, onConfirm, onCancel }: { open: boolean; onConfirm: () => void; onCancel: () => void }) =>
      open ? (
        <>
          <Pressable testID="undo-confirm" onPress={onConfirm} />
          <Pressable testID="undo-cancel" onPress={onCancel} />
        </>
      ) : null,
  };
});

function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  return {
    r,
    text: () => JSON.stringify(r.toJSON()),
    press: (id: string) => act(() => void r.root.findAllByProps({ testID: id })[0].props.onPress()),
    has: (id: string) => r.root.findAllByProps({ testID: id }).length > 0,
  };
}

const tx = (id: string, over: Partial<TxRow> = {}): TxRow =>
  ({
    id,
    amount: "5000.00",
    currency: "HUF",
    bookingDate: "2026-12-01",
    counterpartyName: "Nordic Bt.",
    remittanceUnstructured: null,
    status: "needs_review",
    unallocatedAmount: null,
    ignoreReason: null,
    hint: null,
    ...over,
  }) as TxRow;

describe("TransactionList", () => {
  const base = { counts: { needs_review: 2, confirmed: 1 }, filter: undefined, onFilter: jest.fn(), onOpen: jest.fn(), onRetry: jest.fn() };

  it("renders rows and opens one", () => {
    const onOpen = jest.fn();
    const { press, text } = render(
      <TransactionList {...base} onOpen={onOpen} transactions={[tx("t1"), tx("t2", { status: "confirmed" })]} loading={false} error={false} />
    );
    expect(text()).toContain("Nordic Bt.");
    press("tx-row-t2");
    expect(onOpen).toHaveBeenCalledWith("t2");
  });

  it("filter chips call onFilter with the status (undefined for all)", () => {
    const onFilter = jest.fn();
    const { press } = render(<TransactionList {...base} onFilter={onFilter} transactions={[tx("t1")]} loading={false} error={false} />);
    press("filter-needs_review");
    expect(onFilter).toHaveBeenCalledWith("needs_review");
    press("filter-all");
    expect(onFilter).toHaveBeenCalledWith(undefined);
  });

  it("early-returns a loading state, an error state with retry, and the two empty states", () => {
    const loading = render(<TransactionList {...base} transactions={[]} loading error={false} />);
    expect(loading.has("state-loading")).toBe(true);

    const onRetry = jest.fn();
    const err = render(<TransactionList {...base} onRetry={onRetry} transactions={[]} loading={false} error />);
    err.press("state-error");
    expect(onRetry).toHaveBeenCalled();

    const first = render(<TransactionList {...base} transactions={[]} loading={false} error={false} />);
    expect(first.text()).toContain("bank.empty.first.title");

    const filtered = render(<TransactionList {...base} filter="ignored" transactions={[]} loading={false} error={false} />);
    expect(filtered.text()).toContain("bank.empty.filter.title");
  });

  it("marks an overpayment on the row", () => {
    const { text } = render(
      <TransactionList {...base} transactions={[tx("t1", { status: "confirmed", unallocatedAmount: "200.00" })]} loading={false} error={false} />
    );
    expect(text()).toContain("bank.status.overpaid");
  });
});

function matched(over: Partial<BankCandidate> = {}): BankCandidate {
  return {
    matchId: "m1",
    invoice: { id: "i1", number: "INV-1", clientName: "Nordic Bt.", total: "1000.00", outstanding: "0.00", dueDate: "2026-12-01", currency: "HUF" },
    score: 90,
    confidence: "exact",
    reasons: [],
    decision: "confirmed",
    kind: "full",
    ...over,
  };
}

function detail(status: TxRow["status"], candidates: BankCandidate[], over: Partial<TxRow> = {}): BankTransactionDetail {
  return { transaction: tx("t1", { status, ...over }), candidates, whyReview: [], events: [] };
}

describe("TransactionDetailPanel", () => {
  it("other-currency hint: explains, names the invoice and opens it", () => {
    const onOpenInvoice = jest.fn();
    const d = {
      ...detail("unmatched", [], { hint: "referencesOtherCurrency" }),
      hintInvoices: [{ id: "e1", number: "INV-2026-0050", currency: "EUR", outstanding: "300.00" }],
    };
    const { text, press } = render(
      <TransactionDetailPanel detail={d} canWrite busy={false} onUndo={jest.fn()} onRestore={jest.fn()} onOpenInvoice={onOpenInvoice} />
    );
    expect(text()).toContain("bank.hint.otherCurrency");
    expect(text()).toContain("INV-2026-0050");
    press("hint-invoice-e1");
    expect(onOpenInvoice).toHaveBeenCalledWith("e1");
  });

  it("other-currency hint: viewers still get the open button (navigation only)", () => {
    const d = {
      ...detail("unmatched", [], { hint: "referencesOtherCurrency" }),
      hintInvoices: [{ id: "e1", number: "INV-2026-0050", currency: "EUR", outstanding: "300.00" }],
    };
    const { has } = render(
      <TransactionDetailPanel detail={d} canWrite={false} busy={false} onUndo={jest.fn()} onRestore={jest.fn()} onOpenInvoice={jest.fn()} />
    );
    expect(has("hint-invoice-e1")).toBe(true);
  });

  it("hints are hidden once the transfer is no longer unmatched", () => {
    const d = {
      ...detail("confirmed", [matched()], { hint: "referencesOtherCurrency" }),
      hintInvoices: [{ id: "e1", number: "INV-2026-0050", currency: "EUR", outstanding: "300.00" }],
    };
    const { has, text } = render(
      <TransactionDetailPanel detail={d} canWrite busy={false} onUndo={jest.fn()} onRestore={jest.fn()} onOpenInvoice={jest.fn()} />
    );
    expect(has("hint-other-currency")).toBe(false);
    expect(text()).not.toContain("bank.hint.");
  });

  it("undo: asks for confirmation, then calls onUndo with the match id", () => {
    const onUndo = jest.fn();
    const { press, has } = render(
      <TransactionDetailPanel detail={detail("confirmed", [matched()])} canWrite busy={false} onUndo={onUndo} onRestore={jest.fn()} />
    );
    expect(has("undo-confirm")).toBe(false);
    press("undo-open-m1");
    expect(onUndo).not.toHaveBeenCalled();
    press("undo-confirm");
    expect(onUndo).toHaveBeenCalledWith("m1");
  });

  it("undo is also offered for automatic matches", () => {
    const { has } = render(
      <TransactionDetailPanel detail={detail("auto_confirmed", [matched({ decision: "auto" })])} canWrite busy={false} onUndo={jest.fn()} onRestore={jest.fn()} />
    );
    expect(has("undo-open-m1")).toBe(true);
  });

  it("a partial match is shown clearly with the remaining amount", () => {
    const { text } = render(
      <TransactionDetailPanel
        detail={detail("confirmed", [matched({ kind: "partial", invoice: { ...matched().invoice, outstanding: "600.00" } })])}
        canWrite
        busy={false}
        onUndo={jest.fn()}
        onRestore={jest.fn()}
      />
    );
    expect(text()).toContain("bank.status.partial");
    expect(text()).toContain("bank.review.remainsAfter");
    expect(text()).toContain("600 Ft");
  });

  it("a viewer has no undo or restore controls", () => {
    const { has } = render(
      <TransactionDetailPanel detail={detail("confirmed", [matched()])} canWrite={false} busy={false} onUndo={jest.fn()} onRestore={jest.fn()} />
    );
    expect(has("undo-open-m1")).toBe(false);
    const ign = render(
      <TransactionDetailPanel detail={detail("ignored", [], { ignoreReason: "user" })} canWrite={false} busy={false} onUndo={jest.fn()} onRestore={jest.fn()} />
    );
    expect(ign.has("restore")).toBe(false);
  });

  it("history shows translated action labels, not raw codes", () => {
    const d = detail("confirmed", []);
    d.events = [{ id: "e1", action: "auto_confirmed", createdAt: "2026-12-01T10:00:00Z" } as never];
    const { text } = render(<TransactionDetailPanel detail={d} canWrite busy={false} onUndo={jest.fn()} onRestore={jest.fn()} />);
    expect(text()).toContain("bank.history.action.auto_confirmed");
  });

  it("restore is offered for a user-ignored item", () => {
    const onRestore = jest.fn();
    const { press } = render(
      <TransactionDetailPanel detail={detail("ignored", [], { ignoreReason: "user" })} canWrite busy={false} onUndo={jest.fn()} onRestore={onRestore} />
    );
    press("restore");
    expect(onRestore).toHaveBeenCalled();
  });
});

describe("ImportFeedback", () => {
  const counts = { total: 10, new: 6, duplicate: 4, skipped: 0, autoConfirmed: 2, needsReview: 3, unmatched: 1, ignored: 0 };

  it("shows the parse result: new, duplicate and the review call to action", () => {
    const onReview = jest.fn();
    const { text, press } = render(<ImportFeedback result={{ importId: "i", counts, skippedRows: [] }} error={null} fileName="k.csv" onReview={onReview} />);
    expect(text()).toContain("bank.summary.counts");
    expect(text()).toContain("\\\"new\\\":6");
    press("import-review");
    expect(onReview).toHaveBeenCalled();
  });

  it("states skipped rows", () => {
    const { text } = render(
      <ImportFeedback result={{ importId: "i", counts: { ...counts, skipped: 2 }, skippedRows: [{ row: 3, reason: "bad" }, { row: 9, reason: "bad" }] }} error={null} fileName="k.csv" onReview={jest.fn()} />
    );
    expect(text()).toContain("bank.summary.skipped");
  });

  it("an all-duplicate file says so and offers no review call to action", () => {
    const { text, has } = render(
      <ImportFeedback result={{ importId: "i", counts: { ...counts, new: 0, duplicate: 10, needsReview: 0 }, skippedRows: [] }} error={null} fileName="k.csv" onReview={jest.fn()} />
    );
    expect(text()).toContain("bank.error.allDuplicate.title");
    expect(has("import-review")).toBe(false);
  });

  it.each([
    ["unknown_format", "bank.error.unknownFormat.title"],
    ["unreadable_file", "bank.error.unreadable.title"],
    ["too_large", "bank.error.tooLarge.title"],
    ["boom", "bank.error.generic.title"],
  ])("maps the %s error to its message", (code, title) => {
    const { text } = render(<ImportFeedback result={null} error={code} fileName="k.csv" onReview={jest.fn()} />);
    expect(text()).toContain(title);
  });
});
