// e2e/web/dashboard.spec.ts
// Dashboard E2E tests.
import { test, expect } from "@playwright/test";
import { test as authTest, expect as authExpect, gotoApp, hasE2ECredentials } from "./fixtures/auth";

test.describe("Dashboard", () => {
  test.describe("Auth guard", () => {
    test("dashboard redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/dashboard");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });
  });
});

// Signed-in Főoldal (redesign 2026-11, SPEC §7.1). READ-ONLY: the test account
// is on the production database, so these specs only look and navigate; the
// write guard in fixtures/auth.ts fails any test that attempts a write.
// The numbers are live data, so assertions are about structure and wording,
// never about a particular amount or count.
authTest.describe("Főoldal (authenticated, read-only)", () => {
  authTest.skip(
    !hasE2ECredentials,
    "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs."
  );

  // Note: react-native-web does not put testID on Text and Card nodes, so the
  // numbers and captions below are found by their (Hungarian) text.
  authTest("header: title and a one-line to-do summary, no create buttons", async ({ page }) => {
    await gotoApp(page, "/dashboard");

    const header = page.getByTestId("dashboard-header");
    await authExpect(header.getByRole("heading", { name: "Főoldal" })).toBeVisible();
    await authExpect(header).toContainText(/(\d+ teendő vár rád, ebből \d+ sürgős\.|Minden elintézve\.)/);
    // The sidebar / tab bar own "Új számla"; the page header has none (SPEC §7.1).
    await authExpect(header.getByRole("button", { name: /Új (számla|nyugta|partner)/ })).toHaveCount(0);
    // The old KPI-row/quarter switcher is gone.
    await authExpect(page.getByText("Bevétel statisztika")).toHaveCount(0);
  });

  authTest("Kintlévőség hero card shows the outstanding amount, count and as-of date", async ({ page }) => {
    await gotoApp(page, "/dashboard");

    await authExpect(page.getByText("Kintlévőség", { exact: true })).toBeVisible();
    await authExpect(page.getByTestId("dashboard-outstanding-open-all")).toContainText(/\d/);
    await authExpect(page.getByText(/\d+ kifizetetlen számla|Nincs kifizetetlen/)).toBeVisible();
    await authExpect(page.getByText(/mai állapot, \d{4}\. \d{2}\. \d{2}\./)).toBeVisible();
    // The split bar when something is outstanding; with a zero balance there is no
    // bar and no legend, only the count line.
    const bar = page.getByTestId("dashboard-outstanding-bar").or(page.getByTestId("dashboard-outstanding-bar-empty"));
    if ((await page.getByText("Nincs kifizetetlen").count()) > 0) {
      await authExpect(bar).toHaveCount(0);
      await authExpect(page.getByTestId("dashboard-outstanding-count")).toBeVisible();
    } else {
      await authExpect(bar).toBeVisible();
    }
  });

  authTest("the hero card opens the unpaid list on the Számlák screen", async ({ page }) => {
    await gotoApp(page, "/dashboard");

    await page.getByTestId("dashboard-outstanding-open-all").click();
    await page.waitForURL(/\/invoices\?.*status=unpaid/);
    await authExpect(page.getByRole("heading", { name: "Számlák" })).toBeVisible();
  });

  authTest("received-payments and estimated-VAT stat cards render with an honest VAT caveat", async ({ page }) => {
    await gotoApp(page, "/dashboard");

    await authExpect(page.getByText("Beérkezett fizetések")).toBeVisible();
    await authExpect(page.getByText(/\d+ fizetés$/)).toBeVisible();
    await authExpect(page.getByText("Becsült fizetendő ÁFA")).toBeVisible();
    await authExpect(page.getByText(/\d{4}\. [IV]+\. negyedév/)).toBeVisible();
    // The info button explains that it is an estimate and not tax advice.
    await page.getByTestId("dashboard-stat-vat-info").hover();
    await authExpect(page.getByText(/Nem adótanácsadás/)).toBeVisible();
  });

  authTest("Következő lépések lists real to-dos, or the all-clear card", async ({ page }) => {
    await gotoApp(page, "/dashboard");

    const next = page.getByTestId("dashboard-next-steps");
    await authExpect(next.getByRole("heading", { name: "Következő lépések" })).toBeVisible();
    await authExpect(
      page.getByTestId("next-actions-rows").or(page.getByTestId("next-actions-all-clear"))
    ).toBeVisible();
    // The dashboard never offers a NAV re-submit (that stays on the invoice page).
    await authExpect(page.getByRole("button", { name: /Újraküldés a NAV-nak/ })).toHaveCount(0);
  });

  authTest("an overdue to-do opens the overdue list", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    const open = page.getByTestId("next-step-overdue-open");
    await authExpect(
      open.or(page.getByTestId("next-actions-all-clear")).or(page.getByTestId("next-step-drafts")).first()
    ).toBeVisible();
    authTest.skip((await open.count()) === 0, "The test account has no overdue invoices right now.");

    await open.click();
    await page.waitForURL(/\/invoices\?.*status=overdue/);
  });

  authTest("Legutóbbi számlák shows the table (or cards) and an Összes link to Számlák", async ({ page }) => {
    await gotoApp(page, "/dashboard");

    const recent = page.getByTestId("dashboard-recent");
    await authExpect(recent.getByRole("heading", { name: "Legutóbbi számlák" })).toBeVisible();
    await authExpect(
      recent.locator('[data-testid^="invoice-list-table"], [data-testid="dashboard-recent-row"]').first().or(recent.getByText(/Még nincs számla|Nincs/))
    ).toBeVisible();

    await page.getByTestId("dashboard-recent-all").click();
    await page.waitForURL(/\/invoices$/);
    await authExpect(page.getByRole("heading", { name: "Számlák" })).toBeVisible();
  });

  authTest("the M2M diagnostics panel, when the deploy shows it, is collapsed and labelled demo", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("dashboard-recent")).toBeVisible();

    const card = page.getByTestId("m2m-demo-card");
    authTest.skip((await card.count()) === 0, "EXPO_PUBLIC_SHOW_M2M_DEMO is off for this server.");
    await authExpect(card).toBeVisible();
    await authExpect(page.getByTestId("m2m-demo-content")).toHaveCount(0);
    await authExpect(page.getByText("Fejlesztői diagnosztika (demó)")).toBeVisible();
  });

  authTest("no untranslated keys are rendered on the page", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("dashboard-header")).toContainText(/teendő vár rád|Minden elintézve/);
    await authExpect(page.getByText(/\b(home|dashboard|lists|nav)\.[a-zA-Z]+\.[a-zA-Z.]+/)).toHaveCount(0);
  });
});


// Compact pass 2026-12-07 (docs/plans/2026-12-07-compact-dashboard-composer.md, Slice B).
async function boxOf(page: import("@playwright/test").Page, id: string) {
  const b = await page.getByTestId(id).first().boundingBox();
  authExpect(b, `${id} is rendered`).not.toBeNull();
  return b!;
}

authTest.describe("Főoldal layout — desktop 1440×900 (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs.");
  authTest.use({ viewport: { width: 1440, height: 900 } });

  authTest("the recent list starts high; next steps is a 340px column to its right", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("dashboard-recent")).toBeVisible();
    const recent = await boxOf(page, "dashboard-recent");
    const next = await boxOf(page, "dashboard-col-next-steps");
    authExpect(recent.y).toBeLessThanOrEqual(420);
    authExpect(Math.abs(next.width - 340)).toBeLessThanOrEqual(1);
    authExpect(next.x).toBeGreaterThanOrEqual(recent.x + recent.width - 1);
    await authExpect(page.getByTestId("dashboard-recent-all")).toBeVisible();
  });

  authTest("every next-step card is at most 200px high", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("dashboard-recent")).toBeVisible();
    // Wait for the cards (or the all-clear card) so the loop below cannot pass vacuously.
    await authExpect(page.getByTestId("next-actions-rows").or(page.getByTestId("next-actions-all-clear"))).toBeVisible();
    for (const id of ["next-step-nav", "next-step-bank", "next-step-overdue", "next-step-drafts"]) {
      const card = page.getByTestId(id);
      if ((await card.count()) === 0) continue;
      authExpect((await card.first().boundingBox())!.height).toBeLessThanOrEqual(200);
    }
  });

  authTest("no horizontal overflow", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("dashboard-recent")).toBeVisible();
    const overflow = await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);
    authExpect(overflow).toBeLessThanOrEqual(0);
  });
});

authTest.describe("Főoldal layout — phone 375×812 (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs.");
  authTest.use({ viewport: { width: 375, height: 812 } });

  authTest("one merged stat card and 64px two-line recent rows", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    const recent = page.getByTestId("dashboard-recent");
    await authExpect(recent).toBeVisible();
    // Loaded content first (a row or the empty text), the skeleton is a different height.
    await authExpect(
      page.getByTestId("dashboard-recent-row").first().or(recent.getByText(/Még nincs számla|Nincs/)),
    ).toBeVisible({ timeout: 20000 });
    await authExpect(page.getByTestId("dashboard-stat-received-skeleton")).toHaveCount(0);
    const stats = await boxOf(page, "dashboard-stat-list");
    authExpect(stats.height).toBeLessThanOrEqual(96);
    const rows = page.getByTestId("dashboard-recent-row");
    authExpect(await rows.count(), "the test account needs at least one recent invoice for the row check").toBeGreaterThan(0);
    authExpect((await rows.first().boundingBox())!.height).toBeLessThanOrEqual(68);
  });

  authTest("no horizontal overflow", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("dashboard-recent")).toBeVisible();
    const overflow = await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);
    authExpect(overflow).toBeLessThanOrEqual(0);
  });
});
