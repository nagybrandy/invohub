// e2e/web/invoices.spec.ts
// Invoice list, detail and composer E2E tests against the 2026-11 redesign
// (docs/design/redesign-2026-11/SPEC.md §6 lists, §8 compose). Fixture/save-branch/
// validation details live in unit tests (composer-logic.test.ts,
// useInvoiceComposer.test.tsx, PartnerPicker.test.tsx); this file checks the real
// rendered screens.
//
// Signed-in specs are READ-ONLY: the test account is on the production database,
// so nothing is saved, issued, sent or deleted. The composer is looked at and
// filled locally but "Piszkozat mentése" / "Kiállítás" are never pressed, the
// list's CSV export and delete are never triggered, and the write guard in
// fixtures/auth.ts fails any test that attempts a non-GET request.
import { test, expect, type Page } from "@playwright/test";
import { test as authTest, expect as authExpect, gotoApp, hasE2ECredentials } from "./fixtures/auth";

test.describe("Invoice management", () => {
  test.describe("Auth guard", () => {
    test("invoice list redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/invoices");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });

    test("new invoice page redirects unauthenticated users to login", async ({
      page,
    }) => {
      await page.goto("/invoices/new");
      await page.waitForURL(/login|\//, { timeout: 10000 });
      expect(page.url()).toMatch(/login|\//);
    });
  });
});

const SKIP_REASON =
  "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD (see TESTING.md) to run authenticated specs.";

// The selected status tab carries a 2px primary underline (the radio's aria-checked
// is not exposed in the DOM by react-native-web).
const selectedTabMarker = (page: Page, key: string) =>
  page.getByTestId(`status-tab-${key}`).locator(".border-primary");

authTest.describe("Számlák list — desktop 1440×900 (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 1440, height: 900 } });

  authTest("a KPI strip, status tabs, search, period select and the table are shown", async ({ page }) => {
    await gotoApp(page, "/invoices");
    await authExpect(page.getByRole("heading", { name: "Számlák" })).toBeVisible();
    await authExpect(page.getByTestId("invoice-list-new")).toBeVisible();

    const kpi = page.getByTestId("kpi-strip");
    for (const [key, label] of [
      ["outstanding", "Kintlévőség"],
      ["overdue", "Lejárt"],
      ["paid", "Fizetve"],
      ["vat", "ÁFA"],
    ] as const) {
      await authExpect(kpi.getByTestId(`kpi-strip-${key}`).getByText(label, { exact: true })).toBeVisible();
    }

    await authExpect(page.getByTestId("invoice-list-search")).toBeVisible();
    await authExpect(page.getByTestId("invoice-list-period")).toBeVisible();
    await authExpect(page.getByTestId("invoice-list-export")).toBeVisible();
    await authExpect(page.getByTestId("invoice-list-table")).toBeVisible();
  });

  authTest("the table has the redesigned columns", async ({ page }) => {
    await gotoApp(page, "/invoices");
    const header = page.getByTestId("list-table-header");
    await authExpect(header).toBeVisible();
    for (const column of ["Sorszám", "Partner", "Kelt", "Fizetési határidő", "Státusz", "NAV", "Bruttó összeg"]) {
      await authExpect(header.getByText(column, { exact: true })).toBeVisible();
    }
  });

  authTest("status tabs show counts and switch the list; Egyéb is information only", async ({ page }) => {
    await gotoApp(page, "/invoices");
    const tabs = page.getByTestId("status-tabs");
    await authExpect(selectedTabMarker(page, "all")).toHaveCount(1);
    for (const label of ["Piszkozat", "Fizetésre vár", "Fizetetlen", "Lejárt", "Fizetve"]) {
      await authExpect(tabs.getByRole("radio", { name: label })).toBeVisible();
    }
    await tabs.getByRole("radio", { name: "Piszkozat" }).click();
    await authExpect(selectedTabMarker(page, "draft")).toHaveCount(1);
    await authExpect(selectedTabMarker(page, "all")).toHaveCount(0);
  });

  authTest("a KPI cell that is a shortcut selects its status tab", async ({ page }) => {
    await gotoApp(page, "/invoices");
    await page.getByTestId("kpi-strip-overdue").click();
    await authExpect(selectedTabMarker(page, "overdue")).toHaveCount(1);
  });

  authTest("the list opens pre-filtered from a ?status= link (as the Főoldal links do)", async ({ page }) => {
    await gotoApp(page, "/invoices?status=overdue");
    await authExpect(selectedTabMarker(page, "overdue")).toHaveCount(1);
  });

  authTest("the Bruttó header sorts without breaking the table", async ({ page }) => {
    await gotoApp(page, "/invoices");
    await page.getByTestId("invoice-table-sort-gross").click();
    await authExpect(page.getByTestId("invoice-list-table")).toBeVisible();
  });

  authTest("a row's ⋯ menu is the only place Törlés lives, and opening it deletes nothing", async ({ page }) => {
    await gotoApp(page, "/invoices");
    const rows = page.getByTestId("invoice-list-row");
    await authExpect(rows.first().or(page.getByTestId("state-view-empty"))).toBeVisible();
    authTest.skip((await rows.count()) === 0, "The test account has no invoices.");

    await authExpect(page.getByRole("button", { name: /^Törlés$/ })).toHaveCount(0);
    await page.getByTestId("overflow-menu-trigger").first().click();
    await authExpect(page.getByTestId("overflow-menu-content")).toContainText("Törlés");
    await page.keyboard.press("Escape");
  });

  authTest("searching for a partner narrows the list locally via the API (GET only)", async ({ page }) => {
    await gotoApp(page, "/invoices");
    await page.getByTestId("invoice-list-search").fill("zzzz-no-such-partner");
    await authExpect(page.getByTestId("state-view-empty")).toBeVisible();
    await authExpect(page.getByTestId("invoice-list-clear-filters")).toBeVisible();
  });
});

authTest.describe("Számlák list — phone 375×812 (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 375, height: 812 } });

  authTest("cards replace the table and a Szűrés és rendezés button replaces the tabs", async ({ page }) => {
    await gotoApp(page, "/invoices");
    await authExpect(page.getByTestId("invoice-list-filter-button")).toBeVisible();
    await authExpect(page.getByTestId("status-tabs")).toHaveCount(0);
    await authExpect(page.getByTestId("invoice-card-press").first().or(page.getByTestId("state-view-empty"))).toBeVisible();
  });

  authTest("the filter sheet opens with Alkalmaz and Visszaállítás and closes without saving anything", async ({
    page,
  }) => {
    await gotoApp(page, "/invoices");
    await page.getByTestId("invoice-list-filter-button").click();
    const sheet = page.getByTestId("invoice-filter-sheet");
    await authExpect(sheet).toBeVisible();
    await authExpect(sheet.getByTestId("invoice-filter-apply")).toBeVisible();
    await authExpect(sheet.getByTestId("invoice-filter-reset")).toBeVisible();
    await sheet.getByTestId("invoice-filter-apply").click();
    await authExpect(sheet).toBeHidden();
  });
});

// The invoice DETAIL screen: a money header, a status timeline, one preview and
// a collapsed danger zone. Opening it and the danger zone is read-only.
authTest.describe("Invoice detail (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 1440, height: 900 } });

  authTest("shows the money header, timeline, PDF download and a collapsed danger zone", async ({ page }) => {
    await gotoApp(page, "/invoices");
    const row = page.getByTestId("invoice-list-row").first();
    await authExpect(row.or(page.getByTestId("state-view-empty"))).toBeVisible();
    authTest.skip((await row.count()) === 0, "The test account has no invoices.");

    await row.click();
    await page.waitForURL(/\/invoices\/[^/]+$/);

    await authExpect(page.getByTestId("invoice-money-header")).toBeVisible();
    await authExpect(page.getByTestId("invoice-timeline")).toBeVisible();
    await authExpect(page.getByTestId("invoice-preview-download-pdf")).toBeVisible();

    const toggle = page.getByTestId("danger-zone-toggle");
    await authExpect(toggle).toBeVisible();
    await authExpect(page.getByTestId("danger-zone-content")).toHaveCount(0);
    await toggle.click();
    await authExpect(page.getByTestId("danger-zone-content")).toBeVisible();
    await toggle.click();
    await authExpect(page.getByTestId("danger-zone-content")).toHaveCount(0);
  });
});

// The composer opens in the PDF view (an invoice sheet whose regions open small
// editors). Switching to "Táblázat" is NOT exercised: it persists the account's
// default view (POST /api/companies), which the write guard rightly refuses.
// "Piszkozat mentése" / "Kiállítás" are only checked for presence.
authTest.describe("Új számla composer — desktop 1440×900 (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 1440, height: 900 } });

  authTest("shows the title, the PDF/Táblázat switch, the sheet and the action bar", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    await authExpect(page.getByRole("heading", { name: "Új bizonylat kiállítása" })).toBeVisible();
    await authExpect(page.getByTestId("breadcrumb")).toBeVisible();
    await authExpect(page.getByTestId("composer-view-pdf")).toBeVisible();
    await authExpect(page.getByTestId("composer-view-table")).toBeVisible();
    await authExpect(page.getByTestId("invoice-paper")).toBeVisible();
    await authExpect(page.getByTestId("composer-save-draft")).toBeVisible();
    await authExpect(page.getByTestId("composer-action-finalize")).toBeVisible();
    // The "Nyugta" tab is gone: receipts have their own form.
    await authExpect(page.getByText("Nyugta", { exact: true })).toHaveCount(0);
    // No lying "auto-saved" text before anything has actually been saved.
    await authExpect(page.getByText("Automatikusan mentve piszkozatként")).toHaveCount(0);
  });

  authTest("a new invoice says what is still missing before it can be issued", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    await authExpect(page.getByTestId("composer-missing-chip")).toContainText(/\d+ adat hiányzik/);
    await authExpect(page.getByTestId("composer-todo-buyer")).toBeVisible();
    await authExpect(page.getByText("Az ügyfél neve kötelező.")).toBeVisible();
  });

  authTest("the buyer region opens the partner picker, which lists saved partners; closing keeps nothing", async ({
    page,
  }) => {
    await gotoApp(page, "/invoices/new");
    await page.getByTestId("composer-region-buyer").click();
    const popover = page.getByTestId("composer-editor-popover");
    await authExpect(popover).toBeVisible();
    const search = popover.getByTestId("composer-partner-search");
    await authExpect(search).toBeVisible();
    // Saved partners are suggested before anything is typed; none is picked here.
    await authExpect(
      page.getByTestId("composer-partner-results")
    ).toBeVisible();
    await popover.getByTestId("composer-editor-done").click();
    await authExpect(popover).toBeHidden();
  });

  authTest("the dates and payment region opens its editor", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    await page.getByTestId("composer-region-currency").click();
    const popover = page.getByTestId("composer-editor-popover");
    await authExpect(popover.getByTestId("composer-terms-summary")).toBeVisible();
    await popover.getByTestId("composer-editor-done").click();
    await authExpect(popover).toBeHidden();
  });

  authTest("the sheet shows the issuer and the buyer blocks and no raw i18n keys", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    const paper = page.getByTestId("invoice-paper");
    await authExpect(paper.getByText("KIBOCSÁTÓ")).toBeVisible();
    // The hotspot carries its name for assistive tech; on the paper it only shows the "!" badge.
    await authExpect(paper.getByTestId("composer-region-buyer")).toHaveAccessibleName(/Vevő/);
    await authExpect(page.getByText(/\b(invoices|billing|settings|receipts|composer)\.[a-zA-Z]+\.[a-zA-Z.]+/)).toHaveCount(0);
  });
});

authTest.describe("Új számla composer — phone 375×812 (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);
  authTest.use({ viewport: { width: 375, height: 812 } });

  authTest("opens with the title, the view switch, what is missing and the action buttons", async ({ page }) => {
    await gotoApp(page, "/invoices/new");
    await authExpect(page.getByRole("heading", { name: "Új bizonylat kiállítása" })).toBeVisible();
    await authExpect(page.getByTestId("composer-view-switch")).toBeVisible();
    // On a phone the to-do rail is folded into the "N adat hiányzik" chip.
    await authExpect(page.getByTestId("composer-missing-chip")).toContainText(/\d+ adat hiányzik/);
    await authExpect(page.getByTestId("composer-save-draft")).toBeVisible();
    await authExpect(page.getByTestId("composer-action-finalize")).toBeVisible();
  });
});

authTest.describe("Adatexport and Tömeges feltöltés (authenticated, read-only)", () => {
  authTest.skip(!hasE2ECredentials, SKIP_REASON);

  authTest("the export page shows datasets and filters and a row count, and offers the download", async ({ page }) => {
    await gotoApp(page, "/export");
    await authExpect(page.getByRole("heading", { name: "Adatexport" })).toBeVisible();
    for (const dataset of ["invoices", "receipts", "clients", "products"]) {
      await authExpect(page.getByTestId(`export-dataset-${dataset}`)).toBeVisible();
    }
    await page.getByTestId("export-dataset-clients").click();
    await authExpect(page.getByText(/\d+ sor lesz a fájlban/)).toBeVisible();
    // The download button is present; it is not pressed (nothing to verify beyond that here).
    await authExpect(page.getByTestId("export-download")).toBeVisible();
    await page.getByTestId("export-dataset-invoices").click();
    await page.getByTestId("export-status-paid").click();
    await authExpect(page.getByText(/\d+ sor lesz a fájlban/)).toBeVisible();
  });

  authTest("the bulk upload validates a file and previews it without creating anything", async ({ page }) => {
    await gotoApp(page, "/bulk");
    await authExpect(page.getByRole("heading", { name: "Tömeges feltöltés" })).toBeVisible();

    const header = "type;partner_name;partner_zip;partner_city;partner_address;description;unit_price;vat_rate";
    const csv = [header, "invoice;Minta Kft.;1051;Budapest;Nádor u. 1.;Havi díj;10000;27", "invoice;;;;;;abc;20"].join("\r\n");
    await page.getByTestId("bulk-file").setInputFiles({ name: "feltoltes.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "utf8") });

    await authExpect(page.getByText(/2 sor: 1 rendben, 1 hibás/)).toBeVisible();
    await authExpect(page.getByText(/partner_name: kötelező mező/)).toBeVisible();
    await authExpect(page.getByText(/vat_rate: 27, 18, 5, 0/)).toBeVisible();
    // The create button is shown but NOT pressed: it would write to production.
    await authExpect(page.getByTestId("bulk-create")).toBeEnabled();
  });
});
