// e2e/web/email-preview.spec.ts
// Beállítások → E-mailek szövege: the preview shows the template body with the
// sample data filled in. No credentials, no database: the session and every
// /api/* call are answered in the browser (page.route), like bank.spec.ts.
import { test, expect as baseExpect, type Route } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });

const USER = { id: "u-e2e", name: "Teszt Elek", email: "e2e@example.invalid" };
const NOW = "2026-12-08T10:00:00.000Z";

const TEMPLATE = {
  id: "tpl-1",
  userId: USER.id,
  type: "invoice_notification",
  subject: "Számla {{invoiceNumber}}",
  bodyHtml: "<p>Kedves {{clientName}},</p><p>Számla: <strong>{{invoiceNumber}}</strong></p>",
  bodyText: "Kedves {{clientName}}",
  createdAt: NOW,
  updatedAt: NOW,
};

async function handle(route: Route) {
  const path = new URL(route.request().url()).pathname;
  const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
  if (path.startsWith("/api/auth/get-session")) {
    return json({
      session: { id: "s-e2e", userId: USER.id, token: "t", expiresAt: "2099-01-01T00:00:00.000Z", createdAt: NOW, updatedAt: NOW },
      user: { ...USER, emailVerified: true, image: null, createdAt: NOW, updatedAt: NOW },
    });
  }
  if (path === "/api/workspaces") {
    return json({ accounts: [{ id: USER.id, name: USER.name, kind: "person", role: "owner", isOwn: true }], activeId: USER.id });
  }
  if (path === "/api/companies") return json({ company: null });
  if (path === "/api/notifications") return json({ notifications: [], unreadCount: 0 });
  if (path === "/api/assistant/chat") return json({ enabled: false });
  if (path === "/api/email-templates") return json({ templates: [TEMPLATE] });
  return json({});
}

test("e-mail preview shows the template body with sample data", async ({ page }) => {
  await page.route("**/api/**", handle);
  await page.goto("/settings/templates");
  await expect(page.getByTestId("email-preview-subject")).toBeVisible();
  const frame = page.frameLocator('[data-testid="email-preview-frame"]');
  await expect(frame.locator("body")).toContainText("Kedves Minta Kft.,");
  await expect(frame.locator("strong")).toHaveText("INV-2026-00012");
  await expect(frame.locator("body")).not.toContainText("{{");

  // Edits in the visual editor reach the preview without saving.
  const editor = page.getByTestId("email-body-editor");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Üdv");
  await expect(frame.locator("body")).toContainText("Üdv");
});
