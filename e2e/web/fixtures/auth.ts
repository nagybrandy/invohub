// e2e/web/fixtures/auth.ts
// Authenticated Playwright fixture: signs in once per worker via the real login page
// and reuses the resulting storage state (cookies) across tests in that worker.
//
// Requires E2E_TEST_EMAIL / E2E_TEST_PASSWORD to point at a real, already-created
// account (see scripts/create-test-user.mjs). Specs that need a signed-in session
// should import `test`/`expect` from this module instead of "@playwright/test", and
// guard their describe block with:
//
//   test.skip(!hasE2ECredentials, "Set E2E_TEST_EMAIL/E2E_TEST_PASSWORD to run this suite.");
//
// so the suite reports a clear skip reason instead of silently doing nothing when the
// env vars aren't set (e.g. on a contributor's machine or a PR from a fork).
import fs from "node:fs";
import path from "node:path";
import { test as base, expect as baseExpect, type Page } from "@playwright/test";

// The signed-in screens load live data from a remote database, and the first hit
// on a cold Metro bundle is slow: 5s (the Playwright default) is too tight.
const expect = baseExpect.configure({ timeout: 15_000 });

export const E2E_TEST_EMAIL = process.env.E2E_TEST_EMAIL;
export const E2E_TEST_PASSWORD = process.env.E2E_TEST_PASSWORD;

export const hasE2ECredentials = Boolean(E2E_TEST_EMAIL && E2E_TEST_PASSWORD);

const AUTH_DIR = path.join(__dirname, ".auth");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * POST endpoints that only compute a response and write nothing: the composer's
 * live invoice preview sends the draft in the body (too large for a GET).
 */
const READ_ONLY_POSTS = [/^\/api\/invoices\/preview\/(layout|pdf)$/];

/**
 * Fire-and-forget beacons the app sends on every page (the cookieless analytics
 * view beacon). They would write to the DB, so they are answered with 204 here
 * instead of reaching the server, and do not fail the test.
 */
const STUBBED_BEACONS = [/^\/api\/analytics\/view$/];

export function isStubbedBeacon(method: string, url: string): boolean {
  if (method.toUpperCase() !== "POST") return false;
  try {
    const pathname = new URL(url).pathname;
    return STUBBED_BEACONS.some((re) => re.test(pathname));
  } catch {
    return false;
  }
}

/** Only the auth endpoints (sign-in, session refresh, sign-out) and read-only previews may be sent. */
export function isAllowedRequest(method: string, url: string): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  try {
    const pathname = new URL(url).pathname;
    if (/^\/api\/auth(\/|$)/.test(pathname)) return true;
    return method.toUpperCase() === "POST" && READ_ONLY_POSTS.some((re) => re.test(pathname));
  } catch {
    return false;
  }
}

export const test = base.extend<{ writeGuard: string[] }, { workerStorageState: string }>({
  storageState: ({ workerStorageState }, use) => use(workerStorageState),

  // The test account lives on the PRODUCTION database, so signed-in specs are
  // read-only. This auto fixture aborts every non-GET request except /api/auth/*
  // and fails the test afterwards if any was attempted (even if the UI swallowed
  // the network error).
  writeGuard: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      await context.route(
        () => true,
        (route) => {
          const request = route.request();
          if (isAllowedRequest(request.method(), request.url())) return route.fallback();
          if (isStubbedBeacon(request.method(), request.url())) return route.fulfill({ status: 204 });
          blocked.push(`${request.method()} ${request.url()}`);
          return route.abort("blockedbyclient");
        }
      );
      await use(blocked);
      // Don't let a handler still in flight keep the worker from shutting down.
      await context.unrouteAll({ behavior: "ignoreErrors" });
      expect(blocked, "signed-in specs are read-only: a write request was attempted").toEqual([]);
    },
    { auto: true },
  ],

  workerStorageState: [
    async ({ browser }, use, workerInfo) => {
      if (!hasE2ECredentials) {
        // Nothing to authenticate. Specs must guard with `test.skip(!hasE2ECredentials, ...)`
        // so they never actually run an unauthenticated page against these tests.
        await use("");
        return;
      }

      const fileName = path.join(AUTH_DIR, `${workerInfo.parallelIndex}.json`);
      if (fs.existsSync(fileName)) {
        await use(fileName);
        return;
      }

      // browser.newPage() does not inherit the project's baseURL, so a bare
      // "/login" is an invalid URL — pass it explicitly.
      const page = await browser.newPage({ baseURL: workerInfo.project.use.baseURL });
      await page.goto("/login");
      await page.getByTestId("login-hydrated").waitFor({ state: "visible" });
      await page.getByPlaceholder("te@pelda.hu").fill(E2E_TEST_EMAIL!);
      await page.locator('input[type="password"]').fill(E2E_TEST_PASSWORD!);
      await page.getByRole("button", { name: "Bejelentkezés" }).click();
      await page.waitForURL(/\/dashboard/, { timeout: 15000 });

      fs.mkdirSync(AUTH_DIR, { recursive: true });
      await page.context().storageState({ path: fileName });
      await page.close();
      await use(fileName);
    },
    { scope: "worker" },
  ],
});

/**
 * Opens an in-app route and waits for the signed-in shell (desktop sidebar or
 * phone tab bar) instead of sleeping or waiting for the network to go idle.
 */
export async function gotoApp(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByTestId(/^(app-sidebar|mobile-tab-bar)$/)).toBeVisible();
}

export { expect };
