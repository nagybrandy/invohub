// e2e/web/navigation.spec.ts
// Web navigation smoke for public routes, plus the signed-in app shell of the
// 2026-11 redesign (docs/design/redesign-2026-11/SPEC.md §5): navy sidebar +
// slim top bar on desktop, header + tab bar with the Új / Továbbiak sheets on
// the phone. READ-ONLY: nothing is created, saved or signed out.
import { test, expect } from "@playwright/test";
import { test as authTest, expect as authExpect, gotoApp, hasE2ECredentials } from "./fixtures/auth";

test.describe("Public navigation", () => {
  test("settings route requires auth", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForURL(/login|\//);
    expect(page.url()).toMatch(/login|\//);
  });

  test("dashboard route requires auth", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL(/login|\//);
    expect(page.url()).toMatch(/login|\//);
  });
});

const SKIP_REASON =
  "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs.";

authTest.describe("Desktop shell (authenticated, 1440x900)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 1440, height: 900 } });

  authTest("the sidebar lists the primary sections in order, then the secondary tools", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    const primary = page.getByTestId("sidebar-nav-primary");
    await authExpect(primary.getByRole("link")).toHaveText([
      "Főoldal",
      "Számlák",
      "Nyugták",
      "Partnerek",
      "Termékek",
      "Beállítások",
    ]);
    const secondary = page.getByTestId("sidebar-nav-secondary");
    await authExpect(secondary.getByRole("link", { name: "Adatexport" })).toBeVisible();
    await authExpect(secondary.getByRole("link", { name: "Tömeges feltöltés" })).toBeVisible();
  });

  for (const [label, url] of [
    ["Számlák", /\/invoices$/],
    ["Nyugták", /\/receipts$/],
    ["Partnerek", /\/clients$/],
    ["Termékek", /\/products$/],
    ["Beállítások", /\/settings\/company$/],
    ["Adatexport", /\/export$/],
  ] as const) {
    authTest(`${label} is one click away in the sidebar`, async ({ page }) => {
      await gotoApp(page, "/dashboard");
      await page.getByTestId("app-sidebar").getByRole("link", { name: label }).click();
      await page.waitForURL(url);
      await authExpect(page.getByTestId("app-sidebar").getByRole("link", { name: label })).toHaveAttribute(
        "aria-current",
        "page"
      );
    });
  }

  authTest("the split create button's main part opens a new invoice", async ({ page }) => {
    await gotoApp(page, "/clients");
    await page.getByTestId("new-create-main").click();
    await page.waitForURL(/\/invoices\/new/);
    await authExpect(page.getByRole("heading", { name: "Új bizonylat kiállítása" })).toBeVisible();
  });

  authTest("the split create button's arrow offers Új számla / Új nyugta / Új partner", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("new-create-arrow").click();
    const menu = page.getByTestId("new-create-menu");
    await authExpect(menu.getByRole("menuitem")).toHaveText(["Új számla", "Új nyugta", "Új partner"]);
    await page.getByTestId("new-create-receipt").click();
    await page.waitForURL(/\/receipts\/new/);
  });

  authTest("the top bar has the search field and the bell, but no theme or language switch", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    const bar = page.getByTestId("app-topstrip");
    await authExpect(bar.getByPlaceholder("Keresés")).toBeVisible();
    await authExpect(bar.getByRole("button", { name: /Értesítések/ })).toBeVisible();
    await authExpect(page.getByTestId("app-topstrip-theme-toggle")).toHaveCount(0);
  });

  authTest("the bell opens the notification panel and Escape closes it", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("app-topstrip").getByRole("button", { name: /Értesítések/ }).click();
    await authExpect(page.getByTestId("notification-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await authExpect(page.getByTestId("notification-panel")).toBeHidden();
  });

  authTest("global search shows results (or an empty note) under the field", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("app-topstrip").getByPlaceholder("Keresés").fill("Tech");
    await authExpect(
      page.getByTestId("global-search-result").first().or(page.getByTestId("global-search-empty"))
    ).toBeVisible();
  });

  authTest("the account menu shows the user, the companies and the exit rows; sign-out only asks", async ({
    page,
  }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("sidebar-account-button").click();
    const menu = page.getByTestId("account-menu");
    await authExpect(menu.getByText("Bejelentkezve")).toBeVisible();
    await authExpect(menu.getByText("Cégeid")).toBeVisible();
    await authExpect(menu.getByTestId("account-edit-company")).toBeVisible();
    await authExpect(menu.getByTestId("account-manage")).toBeVisible();

    await menu.getByTestId("account-sign-out").click();
    await authExpect(page.getByTestId("logout-confirm")).toBeVisible();
    // Cancel: the confirm must not sign the (shared) test account out.
    await page.getByTestId("logout-confirm-cancel").click();
    await authExpect(page.getByTestId("logout-confirm")).toBeHidden();
    await authExpect(page).toHaveURL(/\/dashboard/);
  });

  authTest("the account menu's company link opens Céges profil", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("sidebar-account-button").click();
    await page.getByTestId("account-edit-company").click();
    await page.waitForURL(/\/settings\/company/);
  });

  authTest("the collapse toggle turns the sidebar into a rail and the choice survives a reload", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    const toggle = page.getByTestId("sidebar-collapse-toggle");
    await authExpect(toggle).toHaveAttribute("aria-label", "Oldalsáv összecsukása");
    await toggle.click();
    await authExpect(toggle).toHaveAttribute("aria-label", "Oldalsáv kinyitása");
    await authExpect(page.getByTestId("sidebar-nav-primary").getByText("Számlák")).toBeHidden();

    await page.reload();
    await authExpect(page.getByTestId("sidebar-collapse-toggle")).toHaveAttribute("aria-label", "Oldalsáv kinyitása");
  });
});

authTest.describe("Tablet shell (authenticated, 900x850)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 900, height: 850 } });

  authTest("the sidebar is a rail by default between 701 and 1099px", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("sidebar-collapse-toggle")).toHaveAttribute("aria-label", "Oldalsáv kinyitása");
    await authExpect(page.getByTestId("sidebar-nav-primary").getByText("Számlák")).toBeHidden();
    // Icons stay reachable by their accessible name.
    await authExpect(page.getByTestId("sidebar-nav-primary").getByRole("link", { name: "Számlák" })).toBeVisible();
  });

  authTest("an explicit choice to expand wins over the width default and survives a reload", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.evaluate(() => window.localStorage.setItem("invohub.sidebar.collapsed", "0"));
    await page.reload();
    await authExpect(page.getByTestId("sidebar-nav-primary").getByText("Számlák")).toBeVisible();
  });
});

authTest.describe("Phone shell (authenticated, 375x812)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 375, height: 812 } });

  authTest("a header with the account button, search and bell sits above a five-tab bar", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("app-sidebar")).toHaveCount(0);
    await authExpect(page.getByTestId("header-account-button")).toBeVisible();
    await authExpect(page.getByTestId("mobile-search-button")).toBeVisible();
    await authExpect(page.getByTestId("mobile-notification-bell")).toBeVisible();

    const bar = page.getByTestId("mobile-tab-bar");
    await authExpect(bar.getByRole("link")).toHaveText(["Főoldal", "Számlák", "Partnerek"]);
    await authExpect(bar.getByRole("button")).toHaveText(["Új", "Továbbiak"]);
    await authExpect(page.getByTestId("tab-dashboard")).toHaveAttribute("aria-current", "page");
  });

  authTest("the tabs navigate to Számlák and Partnerek", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("tab-invoices").click();
    await page.waitForURL(/\/invoices$/);
    await page.getByTestId("tab-partners").click();
    await page.waitForURL(/\/clients$/);
  });

  authTest("the Új tab opens a sheet with Új számla and Új nyugta", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("tab-new").click();
    const sheet = page.getByTestId("new-sheet");
    await authExpect(sheet.getByTestId("new-sheet-invoice")).toBeVisible();
    await authExpect(sheet.getByTestId("new-sheet-receipt")).toBeVisible();

    await sheet.getByTestId("new-sheet-invoice").click();
    await page.waitForURL(/\/invoices\/new/);
  });

  authTest("the Továbbiak sheet reaches Nyugták, Termékek and Beállítások and ends with Kijelentkezés", async ({
    page,
  }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("tab-more").click();
    const sheet = page.getByTestId("more-sheet");
    await authExpect(sheet.getByTestId("more-sheet-receipts")).toBeVisible();
    await authExpect(sheet.getByTestId("more-sheet-products")).toBeVisible();
    await authExpect(sheet.getByTestId("more-sheet-settings")).toBeVisible();

    await sheet.getByTestId("more-sheet-sign-out").click();
    await authExpect(page.getByTestId("logout-confirm")).toBeVisible();
    await page.getByTestId("logout-confirm-cancel").click();
    await authExpect(page.getByTestId("logout-confirm")).toBeHidden();

    await page.getByTestId("tab-more").click();
    await page.getByTestId("more-sheet-products").click();
    await page.waitForURL(/\/products/);
  });

  authTest("the header's account button opens the account sheet", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await page.getByTestId("header-account-button").click();
    const sheet = page.getByTestId("account-sheet");
    await authExpect(sheet.getByTestId("account-edit-company")).toBeVisible();
    await authExpect(sheet.getByTestId("account-sign-out")).toBeVisible();
  });
});

authTest.describe("Settings sub-pages (authenticated)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);

  authTest("desktop: the left nav switches between settings pages", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApp(page, "/settings");
    // The bare /settings start page redirects to Céges profil when the nav is beside the page.
    await page.waitForURL(/\/settings\/company/);
    const nav = page.getByTestId("settings-nav-column");
    await authExpect(nav.getByTestId("settings-nav-company")).toHaveAttribute("aria-current", "page");
    await nav.getByTestId("settings-nav-billing").click();
    await page.waitForURL(/\/settings\/billing/);
    await authExpect(nav.getByTestId("settings-nav-billing")).toHaveAttribute("aria-current", "page");
  });

  authTest("phone: a settings sub-page offers a one-tap way back to the Beállítások list", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoApp(page, "/settings/appearance");
    await page.getByTestId("settings-back-link").click();
    await page.waitForURL(/\/settings$/);
    await authExpect(page.getByTestId("settings-start")).toBeVisible();
  });
});
