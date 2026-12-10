// e2e/web/receipts.spec.ts
// Receipt management E2E tests (list + the "Új nyugta" form, redesign 2026-11).
// Signed-in specs are READ-ONLY (production test account): the form is opened,
// switched between modes and looked at, but "Nyugta kiállítása" is never
// pressed. The write guard in fixtures/auth.ts fails any attempted write.
import { test, expect } from "@playwright/test";
import { test as authTest, expect as authExpect, gotoApp, hasE2ECredentials } from "./fixtures/auth";

test.describe("Receipt management", () => {
  test.describe("Auth guard", () => {
    test("receipts list redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/receipts");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });

    test("new receipt page redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/receipts/new");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });

    test("receipt detail page redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/receipts/some-id");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });
  });
});

const SKIP_REASON =
  "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs.";

authTest.describe("Receipt list (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);

  authTest("shows the title, a search field, the new-receipt button and a table or cards", async ({ page }) => {
    await gotoApp(page, "/receipts");
    await authExpect(page.getByRole("heading", { name: "Nyugták" })).toBeVisible();
    await authExpect(page.getByTestId("receipts-search")).toBeVisible();
    await authExpect(page.getByTestId("receipts-new")).toBeVisible();
    await authExpect(
      page.getByTestId("receipt-list-table").or(page.getByTestId("receipt-card").first()).or(page.getByText("Még nincs nyugta"))
    ).toBeVisible();
  });

  authTest("the new-receipt button opens the form", async ({ page }) => {
    await gotoApp(page, "/receipts");
    await page.getByTestId("receipts-new").click();
    await page.waitForURL(/\/receipts\/new/);
    await authExpect(page.getByTestId("receipt-create")).toBeVisible();
  });

  authTest("a receipt row opens the receipt detail", async ({ page }) => {
    await gotoApp(page, "/receipts");
    const row = page.getByTestId("list-table-row").or(page.getByTestId("receipt-card")).first();
    await authExpect(row.or(page.getByTestId("state-view-empty"))).toBeVisible();
    authTest.skip((await row.count()) === 0, "The test account has no receipts.");
    await row.click();
    await page.waitForURL(/\/receipts\/[^/]+$/);
  });
});

authTest.describe("Receipt form (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);

  authTest("the form shows the heading, the system-assigned number note and the issue button", async ({ page }) => {
    await gotoApp(page, "/receipts/new");
    await authExpect(page.getByRole("heading", { name: "Új nyugta kiállítása" })).toBeVisible();
    await authExpect(page.getByText(/a rendszer adja ki/)).toBeVisible();
    await authExpect(page.getByTestId("receipt-create")).toBeVisible();
    // The receipt has no free customer-name field.
    await authExpect(page.getByText("Ügyfél neve")).toHaveCount(0);
  });

  authTest("payment methods are offered; no language picker (nyugta is Hungarian-only); receipts are HUF only", async ({ page }) => {
    await gotoApp(page, "/receipts/new");
    await authExpect(page.getByTestId("receipt-payment-method").locator("option")).toHaveText([
      "Készpénz",
      "Bankkártya",
      "Átutalás",
      "Utalvány",
    ]);
    // A nyugta is always Hungarian (Áfa tv. 178. § (4)), so the form has no language picker.
    await authExpect(page.getByTestId("receipt-language")).toHaveCount(0);
    // NAV nyugtaadat-szolgáltatás: no exchange rate is recorded on a receipt,
    // so only HUF can be issued — no currency picker.
    await authExpect(page.getByTestId("receipt-currency-EUR")).toHaveCount(0);
  });

  authTest("Részletes mode has a line item grid and totals; Egyszerű mode swaps it for one amount", async ({
    page,
  }) => {
    await gotoApp(page, "/receipts/new");
    const mode = page.getByTestId("receipt-entry-mode");
    await authExpect(mode.getByText("Részletes")).toBeVisible();
    await authExpect(page.getByTestId("receipt-add-item")).toBeVisible();
    await authExpect(page.getByText("Nettó összesen").first()).toBeVisible();
    await authExpect(page.getByText("Bruttó összesen").first()).toBeVisible();

    await mode.getByText("Egyszerű").click();
    await authExpect(page.getByTestId("receipt-add-item")).toHaveCount(0);
    await authExpect(page.getByTestId("receipt-total-amount")).toBeVisible();
  });

  authTest("adding a line item only changes the form on screen", async ({ page }) => {
    await gotoApp(page, "/receipts/new");
    const rows = page.locator('[data-testid^="receipt-item-"][data-testid$="-description"]');
    const before = await rows.count();
    await page.getByTestId("receipt-add-item").click();
    await authExpect(rows).toHaveCount(before + 1);
  });
});
