// e2e/web/composer-layout.spec.ts
// Layout assertions of the compact composer (docs/plans/2026-12-07-compact-dashboard-composer.md,
// Slice A). Read-only: the composer is looked at, never saved or issued.
import { test as authTest, expect as authExpect, gotoApp, hasE2ECredentials } from "./fixtures/auth";

const SKIP_REASON = "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs.";

/** Switching the view saves the preferred view (POST /api/companies): stub it, the DB is production. */
async function stubViewSave(page: import("@playwright/test").Page) {
  await page.route("**/api/companies", (route) =>
    route.request().method() === "GET" ? route.fallback() : route.fulfill({ status: 200, json: {} }),
  );
}

async function box(page: import("@playwright/test").Page, id: string) {
  const b = await page.getByTestId(id).first().boundingBox();
  authExpect(b, `${id} is rendered`).not.toBeNull();
  return b!;
}

authTest.describe("Composer layout — desktop 1440×900", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 1440, height: 900 } });

  authTest("the view switch never grows past the viewport or changes width", async ({ page }) => {
    await stubViewSave(page);
    await gotoApp(page, "/invoices/new");
    await page.evaluate(() => document.fonts.ready);
    const first = await box(page, "composer-view-switch");
    authExpect(first.x + first.width).toBeLessThanOrEqual(1440);
    await page.getByTestId("composer-region-addLine").click();
    await page.getByTestId("composer-region-addLine").click();
    const afterLines = await box(page, "composer-view-switch");
    await page.getByTestId("composer-view-table").click();
    const table = await box(page, "composer-view-switch");
    for (const b of [afterLines, table]) {
      authExpect(b.x + b.width).toBeLessThanOrEqual(1440);
      authExpect(Math.abs(b.width - first.width)).toBeLessThanOrEqual(1);
    }
  });

  authTest("the add-line link is above the fold and above the bottom bar; the bar is slim", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    const add = await box(page, "composer-region-addLine");
    const bar = await box(page, "composer-bottom-bar");
    authExpect(add.y + add.height).toBeLessThanOrEqual(900);
    authExpect(add.y).toBeLessThanOrEqual(180);
    authExpect(add.y + add.height).toBeLessThanOrEqual(bar.y);
    authExpect(bar.height).toBeLessThanOrEqual(72);
  });

  authTest("table view beside the open preview: one row per item, no stacked card", async ({ page }) => {
    await stubViewSave(page);
    await gotoApp(page, "/invoices/new");
    await page.getByTestId("composer-region-addLine").click();
    await page.getByTestId("composer-view-table").click();
    const row = await box(page, "lineItem-0-row");
    authExpect(row.height).toBeLessThanOrEqual(52);
    await authExpect(page.getByTestId("lineItem-0-stacked")).toHaveCount(0);
  });
});

authTest.describe("Composer layout — phone 375×812", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 375, height: 812 } });

  authTest("the view switch fits and the title is one line", async ({ page }) => {
    await stubViewSave(page);
    await gotoApp(page, "/invoices/new");
    const sw = await box(page, "composer-view-switch");
    authExpect(sw.x + sw.width).toBeLessThanOrEqual(375);
    const heading = await page.getByRole("heading").first().boundingBox();
    authExpect(heading!.height).toBeLessThanOrEqual(32);
    await page.getByTestId("composer-view-table").click();
    const tableHeading = await page.getByRole("heading").first().boundingBox();
    authExpect(tableHeading!.height).toBeLessThanOrEqual(32);
  });

  authTest("no tab bar on the composer, one on the list; the bar is slim", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    await authExpect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
    await authExpect(page.getByTestId("composer-back")).toBeVisible();
    const bar = await box(page, "composer-bottom-bar");
    authExpect(bar.height).toBeLessThanOrEqual(112);
    await gotoApp(page, "/invoices");
    await authExpect(page.getByTestId("mobile-tab-bar")).toBeVisible();
  });

  authTest("the paper window starts high and the whole A4 (about 475px at 60%) sits above the bottom bar", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    const paper = await box(page, "composer-paper-scroll");
    const bar = await box(page, "composer-bottom-bar");
    authExpect(paper.y).toBeLessThanOrEqual(190);
    // The A4 at the phone's 60% zoom is 336×475px: all of it must be visible.
    authExpect(paper.height).toBeGreaterThanOrEqual(470);
    authExpect(paper.y + paper.height).toBeLessThanOrEqual(bar.y + 1);
  });

  authTest("table view: a line item is at most 200px high", async ({ page }) => {
    await stubViewSave(page);
    await gotoApp(page, "/invoices/new");
    await page.getByTestId("composer-view-table").click();
    const card = await box(page, "lineItem-0-stacked");
    authExpect(card.height).toBeLessThanOrEqual(200);
  });
});
