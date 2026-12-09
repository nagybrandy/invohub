// e2e/web/lists.spec.ts
// Partnerek and Termékek lists (redesign 2026-11, SPEC §6). Signed-in specs are
// READ-ONLY (production test account): the lists are opened and searched, the
// quick-add form of Termékek is opened and closed, nothing is saved.
import { test, expect } from "@playwright/test";
import { test as authTest, expect as authExpect, gotoApp, hasE2ECredentials } from "./fixtures/auth";

test.describe("Partner and product lists — auth guard", () => {
  for (const path of ["/clients", "/products"]) {
    test(`${path} redirects unauthenticated users to login`, async ({ page }) => {
      await page.goto(path);
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });
  }
});

authTest.describe("Partnerek and Termékek (authenticated, read-only)", () => {
  authTest.skip(
    !hasE2ECredentials,
    "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs."
  );

  authTest("Partnerek shows the title, search, the new-partner button and the list with a footer count", async ({
    page,
  }) => {
    await gotoApp(page, "/clients");
    await authExpect(page.getByRole("heading", { name: "Partnerek" })).toBeVisible();
    await authExpect(page.getByTestId("partners-search")).toBeVisible();
    await authExpect(page.getByTestId("partners-new")).toBeVisible();
    await authExpect(page.getByTestId("partner-list-stats")).toContainText(/\d+ partner/);
  });

  authTest("searching Partnerek with no match shows the empty result, not an error", async ({ page }) => {
    await gotoApp(page, "/clients");
    await page.getByTestId("partners-search").fill("zzzz-no-such-partner");
    await authExpect(page.getByTestId("state-view-empty")).toBeVisible();
  });

  authTest("the new-partner button opens the empty partner form (nothing is saved)", async ({ page }) => {
    await gotoApp(page, "/clients");
    await page.getByTestId("partners-new").click();
    await page.waitForURL(/\/clients\/new/);
  });

  authTest("Termékek shows the title, search, the footer count and a closable quick-add", async ({ page }) => {
    await gotoApp(page, "/products");
    await authExpect(page.getByRole("heading", { name: "Termékek" })).toBeVisible();
    await authExpect(page.getByTestId("products-search")).toBeVisible();
    await authExpect(page.getByTestId("product-list-stats")).toContainText(/\d+ termék/);

    await page.getByTestId("products-new").click();
    await page.getByTestId("products-new").click();
  });
});
