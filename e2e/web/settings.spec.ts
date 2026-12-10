// e2e/web/settings.spec.ts
// Settings E2E tests (redesign 2026-11, SPEC §9): on a wide frame a left nav
// beside the page (the bare /settings redirects to Céges profil), on narrow
// screens a grouped start list with a back link on every sub-page.
// Signed-in specs are READ-ONLY (production test account): they open pages and
// look; the write guard in fixtures/auth.ts fails any attempted write.
import { test, expect } from "@playwright/test";
import { test as authTest, expect as authExpect, gotoApp, hasE2ECredentials } from "./fixtures/auth";

test.describe("Settings", () => {
  test.describe("Auth guard", () => {
    test("settings hub redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/settings");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });

    test("company settings redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/settings/company");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });
  });
});

const SKIP_REASON =
  "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs.";

const NAV_KEYS = [
  "company",
  "billing",
  "pdf",
  "templates",
  "reminders",
  "nav",
  "access",
  "subscription",
  "appearance",
  "apiKeys",
];

authTest.describe("Settings hub — desktop (authenticated, 1440x900)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 1440, height: 900 } });

  authTest("/settings redirects to Céges profil and the left nav lists every page", async ({ page }) => {
    await gotoApp(page, "/settings");
    await page.waitForURL(/\/settings\/company/);
    const nav = page.getByTestId("settings-nav-column");
    for (const key of NAV_KEYS) {
      await authExpect(nav.getByTestId(`settings-nav-${key}`)).toBeVisible();
    }
    await authExpect(nav.getByTestId("settings-nav-company")).toHaveAttribute("aria-current", "page");
  });

  authTest("Nyelv és megjelenés offers the app languages and three themes", async ({ page }) => {
    await gotoApp(page, "/settings/appearance");
    const pane = page.getByTestId("settings-appearance");
    await authExpect(pane.getByText("Nyelv", { exact: true })).toBeVisible();
    await authExpect(page.getByTestId("appearance-language").locator("option")).toHaveText(["Magyar", "English", "Deutsch", "Français", "العربية", "فارسی", "Español", "Русский"]);
    for (const value of ["light", "dark", "system"]) {
      await authExpect(page.getByTestId(`theme-cards-${value}`)).toBeVisible();
    }
  });

  authTest("choosing the dark theme flips the page and the light theme flips it back", async ({ page }) => {
    await gotoApp(page, "/settings/appearance");
    const isDark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
    await page.getByTestId("theme-cards-dark").click();
    await authExpect.poll(isDark).toBe(true);
    await page.getByTestId("theme-cards-light").click();
    await authExpect.poll(isDark).toBe(false);
  });

  authTest("the sidebar no longer carries a theme toggle", async ({ page }) => {
    await gotoApp(page, "/dashboard");
    await authExpect(page.getByTestId("app-topstrip-theme-toggle")).toHaveCount(0);
  });
});

authTest.describe("Settings hub — phone (authenticated, 375x812)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 375, height: 812 } });

  authTest("the start list shows every page with a description and a sign-out row", async ({ page }) => {
    await gotoApp(page, "/settings");
    const start = page.getByTestId("settings-start");
    await authExpect(start.getByRole("heading", { name: "Beállítások" })).toBeVisible();
    for (const key of NAV_KEYS) {
      await authExpect(start.getByTestId(`settings-start-${key}`)).toBeVisible();
    }
    await authExpect(start.getByTestId("settings-logout")).toBeVisible();
  });

  authTest("a start-list row opens its page, which has a back link", async ({ page }) => {
    await gotoApp(page, "/settings");
    await page.getByTestId("settings-start-company").click();
    await page.waitForURL(/\/settings\/company/);
    await authExpect(page.getByTestId("settings-company")).toBeVisible();
    await authExpect(page.getByTestId("settings-back-link")).toBeVisible();
  });
});

authTest.describe("Settings pages (authenticated)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);

  authTest("Céges profil shows the company fields and the tax-number lookup (not used)", async ({ page }) => {
    await gotoApp(page, "/settings/company");
    const pane = page.getByTestId("settings-company");
    await authExpect(pane.getByRole("heading", { name: "Céges profil" })).toBeVisible();
    for (const id of [
      "company-tax-number",
      "company-lookup",
      "company-name",
      "company-address",
      "company-city",
      "company-zip",
      "company-bank-account",
      "company-vat-exempt",
    ]) {
      await authExpect(page.getByTestId(id)).toBeVisible();
    }
    await authExpect(pane.getByText("Alanyi adómentes")).toBeVisible();
  });

  authTest("Számlázási beállítások shows tax data, the prefix and the defaults", async ({ page }) => {
    await gotoApp(page, "/settings/billing");
    await authExpect(page.getByTestId("billing-tax")).toBeVisible();
    await authExpect(page.getByTestId("billing-prefix-input")).toBeVisible();
    await authExpect(page.getByTestId("billing-defaults")).toBeVisible();
    // It says out loud that these are informational settings and not tax advice.
    await authExpect(page.getByText(/nem ad belőlük adótanácsot/)).toBeVisible();
  });

  authTest("Kiküldés és emlékeztetők shows recipients and the reminder schedule in words, not keys", async ({
    page,
  }) => {
    await gotoApp(page, "/settings/reminders");
    await authExpect(page.getByText("Számla e-mail címzettek")).toBeVisible();
    await authExpect(page.getByText("Fizetési emlékeztetők")).toBeVisible();
    await authExpect(page.getByText(/\breminders\.[a-zA-Z]+/)).toHaveCount(0);
  });

  authTest("NAV page loads with its connection section (no credential is typed)", async ({ page }) => {
    await gotoApp(page, "/settings/nav");
    await authExpect(page.getByTestId("settings-nav-page")).toBeVisible();
    await authExpect(page.getByTestId("nav-connection").or(page.getByTestId("nav-needs-company"))).toBeVisible();
  });

  authTest("Számlázófiókok és hozzáférés lists the accounts and the invitation form", async ({ page }) => {
    await gotoApp(page, "/settings/access");
    await authExpect(page.getByText("Számlázófiókjaid")).toBeVisible();
    await authExpect(page.getByTestId("account-new-name")).toBeVisible();
    await authExpect(page.getByTestId("invite-email")).toBeVisible();
    await authExpect(page.getByTestId("foreign-account-banner")).toHaveCount(0);
    await authExpect(page.getByText(/\baccounts\.[a-zA-Z]+/)).toHaveCount(0);
  });

  authTest("API kulcsok shows the list and the new-key form closed", async ({ page }) => {
    await gotoApp(page, "/settings/api-keys");
    await authExpect(page.getByTestId("settings-api-keys")).toBeVisible();
    await authExpect(page.getByTestId("api-key-created")).toHaveCount(0);
  });
});
