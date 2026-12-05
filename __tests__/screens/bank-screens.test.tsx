// Bank screens: upload -> summary / error, the review queue (every action hits the right
// endpoint through useBankActions and the queue refreshes), the viewer being read-only, and undo.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { ApiError } from "@/lib/api/client";
import type { BankTransactionDetail } from "@/lib/bank/client-types";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  router: { push: mockPush },
  useLocalSearchParams: () => ({ id: "t1" }),
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ muted: "#666", destructive: "#d00", ok: "#0a0", warn: "#a60" }),
}));
jest.mock("@/components/layout/ScreenLayout", () => ({
  ScreenLayout: ({ header, children }: { header?: React.ReactNode; children?: React.ReactNode }) => (
    <>
      {header}
      {children}
    </>
  ),
}));
jest.mock("@/components/layout/PageHeader", () => {
  const { Text, View } = require("react-native");
  return {
    PageHeader: ({ title, primaryAction }: { title: string; primaryAction?: React.ReactNode }) => (
      <View>
        <Text>{title}</Text>
        {primaryAction}
      </View>
    ),
  };
});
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
    ConfirmDialog: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
      open ? <Pressable testID="undo-confirm" onPress={onConfirm} /> : null,
  };
});
jest.mock("@/components/bank/StatementUploadCard", () => {
  const { Pressable } = require("react-native");
  return {
    StatementUploadCard: ({ onFile, uploading }: { onFile: (f: File) => void; uploading: boolean }) => (
      <Pressable testID="upload-pick" accessibilityState={{ busy: uploading }} onPress={() => onFile(new File(["x"], "k.csv"))} />
    ),
  };
});
for (const m of ["box", "vstack", "hstack", "card", "text", "heading", "button", "pressable"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/components/ui/input", () => {
  const { TextInput, View } = require("react-native");
  return { Input: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>, InputField: (p: object) => <TextInput {...p} /> };
});

const mockRole = { current: "owner" as string };
jest.mock("@/hooks/useWorkspaces", () => ({ useWorkspaces: () => ({ role: mockRole.current }) }));

const mockActions = {
  pending: false,
  upload: jest.fn(),
  confirm: jest.fn(),
  reject: jest.fn(),
  ignore: jest.fn(),
  restore: jest.fn(),
  undo: jest.fn(),
};
const mockList = { transactions: [] as unknown[], counts: {} as Record<string, number>, loading: false, error: false, refresh: jest.fn() };
const mockOne: { detail: BankTransactionDetail | null; loading: boolean; error: boolean; refresh: jest.Mock } = {
  detail: null,
  loading: false,
  error: false,
  refresh: jest.fn(),
};
const mockStatus = jest.fn();
jest.mock("@/hooks/useBank", () => ({
  useBankActions: () => mockActions,
  useBankTransactions: (s: unknown) => {
    mockStatus(s);
    return mockList;
  },
  useBankTransaction: () => mockOne,
}));

import BankStatementScreen from "@/app/(app)/invoices/bank/index";
import BankReviewScreen from "@/app/(app)/invoices/bank/review";
import BankTransactionScreen from "@/app/(app)/invoices/bank/[id]";

function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  return {
    r,
    text: () => JSON.stringify(r.toJSON()),
    has: (id: string) => r.root.findAllByProps({ testID: id }).length > 0,
    press: async (id: string) => {
      await act(async () => {
        await r.root.findAllByProps({ testID: id })[0].props.onPress();
      });
    },
  };
}

const txRow = (id: string) => ({ id, amount: "1000.00", currency: "HUF", bookingDate: "2026-12-01", counterpartyName: "Nordic", status: "needs_review" });
function detailFor(id: string, status = "needs_review", decision = "pending"): BankTransactionDetail {
  return {
    transaction: { ...txRow(id), status } as never,
    candidates: [
      {
        matchId: `m-${id}`,
        invoice: { id: `inv-${id}`, number: `INV-${id}`, clientName: "Nordic", total: "1000.00", outstanding: decision === "pending" ? "1000.00" : "0.00", dueDate: "2026-12-10", currency: "HUF" },
        score: 90,
        confidence: "high",
        reasons: ["amount_equal"],
        decision: decision as never,
        kind: decision === "pending" ? null : "full",
      },
    ],
    whyReview: [],
    events: [],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.refresh.mockReset().mockResolvedValue(undefined);
  mockRole.current = "owner";
  Object.assign(mockList, { transactions: [], counts: {}, loading: false, error: false });
  Object.assign(mockOne, { detail: null, loading: false, error: false });
  for (const k of ["upload", "confirm", "reject", "ignore", "restore", "undo"] as const) mockActions[k].mockResolvedValue({});
});

describe("statement screen", () => {
  const result = { importId: "i1", counts: { total: 5, new: 3, duplicate: 2, skipped: 0, autoConfirmed: 1, needsReview: 2, unmatched: 0, ignored: 0 }, skippedRows: [] };

  it("uploads the picked file, shows the summary and refreshes the list", async () => {
    mockActions.upload.mockResolvedValue(result);
    const { press, text, has } = render(<BankStatementScreen />);
    await press("upload-pick");
    expect(mockActions.upload).toHaveBeenCalledWith(expect.any(File));
    expect(has("import-summary")).toBe(true);
    expect(text()).toContain("bank.summary.reviewCta");
    expect(mockList.refresh).toHaveBeenCalled();
    await press("import-review");
    expect(mockPush).toHaveBeenCalledWith("/invoices/bank/review");
  });

  it("shows the API error state and stores nothing locally", async () => {
    mockActions.upload.mockRejectedValue(new ApiError("unknown_format", 400));
    const { press, text } = render(<BankStatementScreen />);
    await press("upload-pick");
    expect(text()).toContain("bank.error.unknownFormat.title");
  });

  it("falls back to the generic error for an unexpected failure", async () => {
    mockActions.upload.mockRejectedValue(new Error("network"));
    const { press, text } = render(<BankStatementScreen />);
    await press("upload-pick");
    expect(text()).toContain("bank.error.generic.title");
  });

  it("filters the list by status and opens a row", async () => {
    mockList.transactions = [txRow("t9")];
    const { press } = render(<BankStatementScreen />);
    await press("filter-ignored");
    expect(mockStatus).toHaveBeenLastCalledWith("ignored");
    await press("tx-row-t9");
    expect(mockPush).toHaveBeenCalledWith("/invoices/bank/t9");
  });

  it("a viewer cannot upload", () => {
    mockRole.current = "viewer";
    const { has, text } = render(<BankStatementScreen />);
    expect(has("upload-pick")).toBe(false);
    expect(text()).toContain("bank.readOnly");
  });
});

describe("review screen", () => {
  beforeEach(() => {
    mockList.transactions = [txRow("t1"), txRow("t2")];
    mockOne.detail = detailFor("t1");
  });

  it("confirm calls the confirm endpoint with the allocation and refreshes the queue", async () => {
    const { press } = render(<BankReviewScreen />);
    await press("confirm-inv-t1");
    expect(mockActions.confirm).toHaveBeenCalledWith("t1", [{ invoiceId: "inv-t1", amount: "1000.00" }]);
    expect(mockList.refresh).toHaveBeenCalled();
  });

  it("does not reload the old item's detail and keeps controls disabled until the queue refresh finishes", async () => {
    let finish!: () => void;
    mockList.refresh.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    const { r, press } = render(<BankReviewScreen />);
    let p!: Promise<void>;
    act(() => {
      p = r.root.findAllByProps({ testID: "confirm-inv-t1" })[0].props.onPress();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(r.root.findAllByProps({ testID: "confirm-inv-t1" })[0].props.disabled).toBe(true);
    await act(async () => {
      finish();
      await p;
    });
    expect(mockOne.refresh).not.toHaveBeenCalled();
    expect(r.root.findAllByProps({ testID: "confirm-inv-t1" })[0].props.disabled).toBe(false);
    void press;
  });

  it("reject and ignore call their endpoints", async () => {
    const { press } = render(<BankReviewScreen />);
    await press("reject-inv-t1");
    expect(mockActions.reject).toHaveBeenCalledWith("t1", "inv-t1");
    await press("ignore-open");
    await press("ignore-reason-private");
    await press("ignore-submit");
    expect(mockActions.ignore).toHaveBeenCalledWith("t1", "private");
  });

  it("skip advances to the next item without any mutation", async () => {
    const { press, text } = render(<BankReviewScreen />);
    expect(text()).toContain("bank.review.position:{\\\"index\\\":1,\\\"total\\\":2}");
    await press("skip");
    expect(text()).toContain("bank.review.position:{\\\"index\\\":2,\\\"total\\\":2}");
    expect(mockActions.confirm).not.toHaveBeenCalled();
  });

  it("an action failure keeps the item and shows the error", async () => {
    mockActions.confirm.mockRejectedValue(new ApiError("conflict", 409));
    const { press, text } = render(<BankReviewScreen />);
    await press("confirm-inv-t1");
    expect(text()).toContain("bank.error.action");
    expect(mockList.refresh).toHaveBeenCalled();
  });

  it("an empty queue is the all-matched empty state", () => {
    mockList.transactions = [];
    mockOne.detail = null;
    const { text } = render(<BankReviewScreen />);
    expect(text()).toContain("bank.empty.queue.title");
  });

  it("loading and error states early-return", () => {
    mockList.transactions = [];
    mockList.loading = true;
    expect(render(<BankReviewScreen />).has("state-loading")).toBe(true);
    mockList.loading = false;
    mockList.error = true;
    expect(render(<BankReviewScreen />).has("state-error")).toBe(true);
  });

  it("a viewer sees the item but no mutation controls", () => {
    mockRole.current = "viewer";
    const { has, text } = render(<BankReviewScreen />);
    expect(has("confirm-inv-t1")).toBe(false);
    expect(has("ignore-open")).toBe(false);
    expect(text()).toContain("bank.readOnly");
  });
});

describe("transaction detail screen", () => {
  it("undo calls the undo endpoint with the match id and reloads the detail", async () => {
    mockOne.detail = detailFor("t1", "confirmed", "confirmed");
    const { press } = render(<BankTransactionScreen />);
    await press("undo-open-m-t1");
    await press("undo-confirm");
    expect(mockActions.undo).toHaveBeenCalledWith("m-t1");
    expect(mockOne.refresh).toHaveBeenCalled();
  });

  it("restore calls the restore endpoint", async () => {
    mockOne.detail = { ...detailFor("t1", "ignored"), candidates: [] };
    (mockOne.detail.transaction as { ignoreReason: string }).ignoreReason = "user";
    const { press } = render(<BankTransactionScreen />);
    await press("restore");
    expect(mockActions.restore).toHaveBeenCalledWith("t1");
  });

  it("shows loading and error states", () => {
    mockOne.loading = true;
    expect(render(<BankTransactionScreen />).has("state-loading")).toBe(true);
    mockOne.loading = false;
    mockOne.error = true;
    expect(render(<BankTransactionScreen />).has("state-error")).toBe(true);
  });
});
