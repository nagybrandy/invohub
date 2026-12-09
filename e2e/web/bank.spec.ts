// e2e/web/bank.spec.ts
// Banki kivonat: upload -> summary -> review queue -> confirm -> undo, end to end in the
// real web UI. Runs WITHOUT credentials and touches no database: the session and every
// /api/* call are answered in the browser by an in-memory fake (page.route), so the
// writes this flow makes never leave the page. What it proves: the UI sends no confirm
// until a person presses "Ez az", undo asks first, and the screens wire together. The
// server-side auto-confirm gate is unit-tested in lib/bank-matching.
import {
  test,
  expect as baseExpect,
  type Page,
  type Route,
} from "@playwright/test";

// Cold Metro bundles on CI runners are slow; mocked answers themselves are instant.
const expect = baseExpect.configure({ timeout: 15_000 });

const USER = { id: "u-e2e", name: "Teszt Elek", email: "e2e@example.invalid" };
const NOW = "2026-12-08T10:00:00.000Z";

type Tx = {
  id: string;
  status: "needs_review" | "confirmed" | "unmatched";
  amount: string;
  remittance: string;
};

const INVOICE = {
  id: "inv-1",
  number: "INV-2026-0147",
  clientName: "Minta Kft.",
  total: "127000.00",
  outstanding: "127000.00",
  dueDate: "2026-11-15",
  currency: "HUF",
};

function txRow(t: Tx) {
  return {
    id: t.id,
    userId: USER.id,
    importId: "imp-1",
    source: "file",
    dedupeKey: `k-${t.id}`,
    ownAccount: "HU00",
    bookingDate: "2026-11-03",
    valueDate: "2026-11-03",
    amount: t.amount,
    currency: "HUF",
    counterpartyName: "Minta Kft.",
    counterpartyAccount: null,
    remittanceUnstructured: t.remittance,
    remittanceStructured: null,
    bankRef: "REF-1",
    endToEndId: null,
    status: t.status,
    ignoreReason: null,
    unallocatedAmount: null,
    hint: null,
  };
}

/** In-memory stand-in for the API. Records every write so the test can assert on them. */
function fakeApi() {
  const state = {
    txs: [] as Tx[],
    decision: "pending" as "pending" | "confirmed" | "undone",
    writes: [] as { path: string; body: unknown }[],
  };

  const counts = () =>
    state.txs.reduce<Record<string, number>>(
      (acc, t) => ({ ...acc, [t.status]: (acc[t.status] ?? 0) + 1 }),
      {},
    );

  const detail = (t: Tx) => ({
    transaction: txRow(t),
    candidates: [
      {
        matchId: "m-1",
        invoice: {
          ...INVOICE,
          outstanding:
            state.decision === "confirmed" ? "0.00" : INVOICE.outstanding,
        },
        score: 70,
        confidence: "high",
        reasons: ["amount_equal", "counterparty_exact"],
        decision: state.decision,
        kind: "full",
      },
    ],
    whyReview: t.status === "needs_review" ? ["noInvoiceNumber"] : [],
    events: [],
  });

  async function handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body });

    if (method !== "GET" && !path.startsWith("/api/auth")) {
      let body: unknown = null;
      try {
        body = req.postDataJSON();
      } catch {
        body = "(multipart)";
      }
      state.writes.push({ path, body });
    }

    if (path.startsWith("/api/auth/get-session")) {
      return json({
        session: {
          id: "s-e2e",
          userId: USER.id,
          token: "t",
          expiresAt: "2099-01-01T00:00:00.000Z",
          createdAt: NOW,
          updatedAt: NOW,
        },
        user: {
          ...USER,
          emailVerified: true,
          image: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      });
    }
    if (path === "/api/workspaces") {
      return json({
        accounts: [
          {
            id: USER.id,
            name: USER.name,
            kind: "person",
            role: "owner",
            isOwn: true,
          },
        ],
        activeId: USER.id,
      });
    }
    if (path === "/api/companies") return json({ company: null });
    if (path === "/api/notifications")
      return json({ notifications: [], unreadCount: 0 });
    if (path === "/api/assistant/chat") return json({ enabled: false });

    if (path === "/api/bank/summary") {
      return json({
        needsReview: counts().needs_review ?? 0,
        latestImportAt: state.txs.length ? NOW : null,
      });
    }
    if (path === "/api/bank/imports" && method === "POST") {
      state.txs = [
        {
          id: "tx-1",
          status: "needs_review",
          amount: "127000.00",
          remittance: "havi dij",
        },
      ];
      return json(
        {
          importId: "imp-1",
          counts: {
            total: 1,
            new: 1,
            duplicate: 0,
            skipped: 0,
            autoConfirmed: 0,
            needsReview: 1,
            unmatched: 0,
            ignored: 0,
          },
          skippedRows: [],
        },
        201,
      );
    }
    if (path === "/api/bank/transactions") {
      const status = url.searchParams.get("status");
      const list = state.txs
        .filter((t) => !status || t.status === status)
        .map(txRow);
      return json({ transactions: list, nextCursor: null, counts: counts() });
    }
    const one = /^\/api\/bank\/transactions\/([^/]+)(?:\/(confirm))?$/.exec(
      path,
    );
    if (one) {
      const t = state.txs.find((x) => x.id === one[1]);
      if (!t) return json({ error: "not_found" }, 404);
      if (one[2] === "confirm") {
        t.status = "confirmed";
        state.decision = "confirmed";
        return json({ transaction: txRow(t), matches: [] });
      }
      return json(detail(t));
    }
    if (/^\/api\/bank\/matches\/m-1\/undo$/.test(path)) {
      state.decision = "undone";
      state.txs.forEach((t) => (t.status = "needs_review"));
      return json({ transaction: txRow(state.txs[0]), invoice: {} });
    }

    // Anything else the shell asks for: empty, successful answer.
    return json({});
  }

  return { state, handle };
}

async function setup(page: Page) {
  const api = fakeApi();
  await page.route("**/api/**", (route) => api.handle(route));
  return api;
}

test.describe("Banki kivonat (mocked API, no database)", () => {
  test.setTimeout(120_000);

  test("upload -> review -> confirm only on a human click -> undo", async ({
    page,
  }) => {
    const api = await setup(page);
    // The Metro bundle compiles on first hit; give the first screen time.
    await page.goto("/invoices/bank");
    await expect(page.getByTestId("statement-upload")).toBeVisible({
      timeout: 60_000,
    });

    await page.getByTestId("bank-file").setInputFiles({
      name: "kivonat.xml",
      mimeType: "application/xml",
      buffer: Buffer.from("<Document/>"),
    });
    await expect(page.getByTestId("import-summary")).toBeVisible();
    expect(api.state.writes.map((w) => w.path)).toContain("/api/bank/imports");

    await page.getByTestId("import-review").click();
    await page.waitForURL(/\/invoices\/bank\/review/);
    await expect(page.getByTestId("review-item")).toBeVisible();
    await expect(page.getByTestId("candidate-inv-1")).toContainText(
      "INV-2026-0147",
    );
    // Uploading and opening the queue decided nothing.
    expect(
      api.state.writes.filter((w) => w.path.endsWith("/confirm")),
    ).toHaveLength(0);

    await page.getByTestId("confirm-inv-1").click();
    await expect(page.getByTestId("state-view-empty")).toBeVisible();
    const confirm = api.state.writes.find(
      (w) => w.path === "/api/bank/transactions/tx-1/confirm",
    );
    expect(confirm?.body).toEqual({
      allocations: [{ invoiceId: "inv-1", amount: "127000.00" }],
    });

    await page.goto("/invoices/bank/tx-1");
    await expect(page.getByTestId("matched-m-1")).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId("undo-open-m-1").click();
    // The undo asks first; nothing is sent until it is confirmed.
    await expect(page.getByTestId("undo-dialog")).toBeVisible();
    expect(api.state.writes.some((w) => w.path.includes("/undo"))).toBe(false);
    await page.getByTestId("undo-dialog-confirm").click();
    await expect
      .poll(() =>
        api.state.writes.some((w) => w.path === "/api/bank/matches/m-1/undo"),
      )
      .toBe(true);
    await expect(page.getByTestId("matched-m-1")).toHaveCount(0);
  });
});
