import TestRenderer, { act } from "react-test-renderer";
import { ReviewQueueItem } from "@/components/bank/ReviewQueueItem";
import type { BankCandidate, BankTransactionDetail } from "@/lib/bank/client-types";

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
jest.mock("@/components/ui/input", () => {
  const { TextInput, View } = require("react-native");
  return {
    Input: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    InputField: (props: Record<string, unknown>) => <TextInput {...props} />,
  };
});

function cand(id: string, outstanding: string, over: Partial<BankCandidate> = {}): BankCandidate {
  return {
    matchId: `m-${id}`,
    invoice: { id, number: `INV-${id}`, clientName: "Nordic Bt.", total: outstanding, outstanding, dueDate: "2026-12-01", currency: "HUF" },
    score: 80,
    confidence: "high",
    reasons: ["amount_equal", "counterparty_exact"],
    decision: "pending",
    kind: null,
    ...over,
  };
}

function detail(amount: string, candidates: BankCandidate[], whyReview: string[] = []): BankTransactionDetail {
  return {
    transaction: {
      id: "t1",
      amount,
      currency: "HUF",
      bookingDate: "2026-12-02",
      counterpartyName: "Nordic Bt.",
      remittanceUnstructured: "kifizetes",
      status: "needs_review",
    } as BankTransactionDetail["transaction"],
    candidates,
    whyReview,
    events: [],
  };
}

type Props = React.ComponentProps<typeof ReviewQueueItem>;
function setup(props: Partial<Props> = {}) {
  const handlers = {
    onConfirm: jest.fn(),
    onReject: jest.fn(),
    onIgnore: jest.fn(),
    onSkip: jest.fn(),
  };
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(
    <ReviewQueueItem
      detail={detail("1000.00", [cand("a", "1000.00"), cand("b", "1000.00")], ["sameAmountSeveralInvoices"])}
      canWrite
      busy={false}
      position={{ index: 2, total: 9 }}
      {...handlers}
      {...props}
    />
    );
  });
  const press = (id: string) => act(() => void r.root.findAllByProps({ testID: id })[0].props.onPress());
  const text = () => JSON.stringify(r.toJSON());
  return { r, handlers, press, text };
}

describe("ReviewQueueItem", () => {
  it("explains a typo'd invoice number in the reference", () => {
    const { text } = setup({
      detail: detail("1000.00", [{ ...cand("a", "1000.00"), reasons: ["amount_equal", "invoice_number_similar"] }], [
        "invoiceNumberTypo",
      ]),
    });
    expect(text()).toContain("bank.review.why.invoiceNumberTypo");
    expect(text()).toContain("bank.reason.invoiceNumberSimilar");
  });

  it("shows candidates with reasons as text, the strength, the why-review line and the position", () => {
    const { text } = setup();
    expect(text()).toContain("bank.reason.amountEqual");
    expect(text()).toContain("bank.reason.nameExact");
    expect(text()).toContain("bank.strength.high");
    expect(text()).toContain("bank.review.why.sameAmount");
    expect(text()).toContain("bank.review.position:{\\\"index\\\":2");
    expect(text()).toContain("INV-a");
    expect(text()).toContain("INV-b");
  });

  it("confirms the full amount to the chosen invoice (a different invoice than the top one)", () => {
    const { press, handlers } = setup();
    press("confirm-b");
    expect(handlers.onConfirm).toHaveBeenCalledWith([{ invoiceId: "b", amount: "1000.00" }]);
  });

  it("caps the applied amount at the outstanding on an overpayment", () => {
    const { press, handlers } = setup({ detail: detail("1200.00", [cand("a", "1000.00")]) });
    press("confirm-a");
    expect(handlers.onConfirm).toHaveBeenCalledWith([{ invoiceId: "a", amount: "1000.00" }]);
  });

  it("rejects a candidate with the invoice id", () => {
    const { press, handlers } = setup();
    press("reject-a");
    expect(handlers.onReject).toHaveBeenCalledWith("a");
  });

  it("a shortfall opens the partial panel with the remaining amount instead of confirming", () => {
    const { press, handlers, text } = setup({ detail: detail("400.00", [cand("a", "1000.00")]) });
    expect(text()).toContain("bank.review.remainsAfter");
    expect(text()).toContain("600");
    press("confirm-a");
    expect(handlers.onConfirm).not.toHaveBeenCalled();
    expect(text()).toContain("bank.partial.title");
    expect(text()).toContain("bank.partial.remaining");
    expect(text()).toContain("600");
  });

  it("partial: editing the amount updates the remaining balance and submits that amount", () => {
    const { press, handlers, r, text } = setup();
    press("partial-a");
    act(() => r.root.findByProps({ testID: "partial-amount" }).props.onChangeText("250,5"));
    expect(text()).toContain("750 Ft");
    press("partial-submit");
    expect(handlers.onConfirm).toHaveBeenCalledWith([{ invoiceId: "a", amount: "250.50" }]);
  });

  it("partial: refuses an amount above the transfer or the outstanding", () => {
    const { press, handlers, r, text } = setup();
    press("partial-a");
    act(() => r.root.findByProps({ testID: "partial-amount" }).props.onChangeText("1500"));
    press("partial-submit");
    expect(handlers.onConfirm).not.toHaveBeenCalled();
    expect(text()).toContain("bank.partial.invalid");
  });

  it("split: allocates across invoices and confirms every allocation in one call", () => {
    const { press, handlers, r } = setup({
      detail: detail("1500.00", [cand("a", "1000.00"), cand("b", "500.00")]),
    });
    press("split-open");
    act(() => r.root.findByProps({ testID: "split-amount-a" }).props.onChangeText("1000"));
    act(() => r.root.findByProps({ testID: "split-amount-b" }).props.onChangeText("500"));
    press("split-submit");
    expect(handlers.onConfirm).toHaveBeenCalledWith([
      { invoiceId: "a", amount: "1000.00" },
      { invoiceId: "b", amount: "500.00" },
    ]);
  });

  it("split: blocks over-allocation", () => {
    const { press, handlers, r, text } = setup({
      detail: detail("1000.00", [cand("a", "1000.00"), cand("b", "800.00")]),
    });
    press("split-open");
    act(() => r.root.findByProps({ testID: "split-amount-a" }).props.onChangeText("1000"));
    act(() => r.root.findByProps({ testID: "split-amount-b" }).props.onChangeText("100"));
    press("split-submit");
    expect(handlers.onConfirm).not.toHaveBeenCalled();
    expect(text()).toContain("bank.split.over");
  });

  it("ignore with a reason", () => {
    const { press, handlers } = setup();
    press("ignore-open");
    press("ignore-reason-private");
    press("ignore-submit");
    expect(handlers.onIgnore).toHaveBeenCalledWith("private");
  });

  it("skip moves on without a mutation", () => {
    const { press, handlers } = setup();
    press("skip");
    expect(handlers.onSkip).toHaveBeenCalled();
    expect(handlers.onConfirm).not.toHaveBeenCalled();
  });

  it("a viewer sees no mutation controls", () => {
    const { r, text } = setup({ canWrite: false });
    for (const id of ["confirm-a", "reject-a", "partial-a", "split-open", "ignore-open"]) {
      expect(r.root.findAllByProps({ testID: id })).toHaveLength(0);
    }
    expect(text()).toContain("bank.readOnly");
  });

  it("disables the buttons while a request is pending", () => {
    const { r, handlers } = setup({ busy: true });
    const btn = r.root.findAllByProps({ testID: "confirm-a" })[0];
    expect(btn.props.disabled).toBe(true);
    act(() => void btn.props.onPress?.());
    expect(handlers.onConfirm).not.toHaveBeenCalled();
  });

  it("hides rejected candidates and explains when none are left", () => {
    const { r, text } = setup({ detail: detail("1000.00", [cand("a", "1000.00", { decision: "rejected" })]) });
    expect(r.root.findAllByProps({ testID: "confirm-a" })).toHaveLength(0);
    expect(text()).toContain("bank.review.noCandidates");
  });
});
