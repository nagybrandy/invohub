// lib/assistant/secure-update.ts
// The secure form's submit. Values go straight from the client to the SAME
// endpoints the Settings screens use (POST /api/companies, Better Auth), and
// never to /api/assistant/*. The only thing that comes back to the chat is
// "updated" or "failed": no values, no error text that could echo them.
import { apiFetch } from "@/lib/api/client";
import type { SecureFormKind } from "@/lib/assistant/cards";

export type SecureResult = "updated" | "failed";
export type SecureValues = Record<string, string>;

const NAV_FIELDS = ["navTechnicalUser", "navTechnicalPassword", "navXmlSignKey", "navXmlChangeKey"] as const;

export async function submitSecureUpdate(kind: SecureFormKind, values: SecureValues): Promise<SecureResult> {
  try {
    if (kind === "nav_credentials") {
      // The settings endpoint upserts the whole company: send the name, plus only the fields the user filled in.
      const current = await apiFetch<{ company: { name?: string } | null }>("/api/companies");
      const name = current?.company?.name;
      if (!name) return "failed";
      const body: Record<string, string> = { name };
      for (const field of NAV_FIELDS) {
        const value = values[field]?.trim();
        if (value) body[field] = value;
      }
      await apiFetch("/api/companies", { method: "POST", body: JSON.stringify(body) });
      return "updated";
    }
    // Loaded on demand: the auth client pulls in secure-store and the Better Auth runtime, which the chat panel does not need until now.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { authClient } = require("@/lib/auth-client") as typeof import("@/lib/auth-client");
    if (kind === "login_password") {
      const res = await authClient.changePassword({
        currentPassword: values.currentPassword ?? "",
        newPassword: values.newPassword ?? "",
        revokeOtherSessions: true,
      });
      return res?.error ? "failed" : "updated";
    }
    const res = await authClient.changeEmail({ newEmail: values.newEmail ?? "", callbackURL: "/" });
    return res?.error ? "failed" : "updated";
  } catch {
    // Deliberately no error detail: provider errors can echo request content.
    return "failed";
  }
}
