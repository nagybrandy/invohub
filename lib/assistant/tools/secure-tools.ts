// lib/assistant/tools/secure-tools.ts
// request_secure_update: for settings whose values must NEVER pass through the
// model (NAV technical-user login/password/keys, login e-mail, password). The
// tool takes only a `kind`; it returns a card telling the UI to render a LOCAL
// form that posts straight to the existing settings / auth endpoints. The model
// is told only "form shown"; later it learns "updated" or "failed", never a value.
//
// open_settings_page: API keys (and account deletion, whose legal sign-off is
// pending) are not available through chat: the reply is only a link.
import type { LinkCardData, SecureFormCardData, SecureFormKind } from "@/lib/assistant/cards";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";

export const SECURE_KINDS: readonly SecureFormKind[] = ["nav_credentials", "login_email", "login_password"];

type SecureInput = { kind: SecureFormKind };

export const requestSecureUpdateTool: AssistantTool<SecureInput> = {
  name: "request_secure_update",
  description:
    "Show the user a secure form to change NAV technical-user credentials (nav_credentials), the login e-mail (login_email) or the password (login_password). You NEVER ask for, see or pass these values: the user types them into the form, which saves them directly. Takes no values.",
  level: "read",
  parameters: {
    type: "object",
    properties: { kind: { type: "string", enum: [...SECURE_KINDS] } },
    required: ["kind"],
    additionalProperties: false,
  },
  parse: (raw) => parseStrictObject<SecureInput>(raw, { kind: { type: "enum", required: true, values: SECURE_KINDS } }),
  async execute({ kind }) {
    const card: SecureFormCardData = { type: "secureForm", kind };
    return {
      status: "secure_form_shown",
      hint: "A secure form is now shown to the user. Do not ask them to type the values here, and never repeat any secret. You will only learn whether it was updated or failed.",
      card,
    };
  },
};

const PAGES = {
  api_keys: "/settings/api-keys",
  account: "/settings",
} as const;

type PageInput = { page: keyof typeof PAGES };

export const openSettingsPageTool: AssistantTool<PageInput> = {
  name: "open_settings_page",
  description:
    "Point the user to a Settings page for something the assistant cannot do in chat: API keys (api_keys) or deleting the account (account). Returns only a link button.",
  level: "read",
  parameters: {
    type: "object",
    properties: { page: { type: "string", enum: Object.keys(PAGES) } },
    required: ["page"],
    additionalProperties: false,
  },
  parse: (raw) => parseStrictObject<PageInput>(raw, { page: { type: "enum", required: true, values: Object.keys(PAGES) } }),
  async execute({ page }) {
    const card: LinkCardData = { type: "link", route: PAGES[page], reason: page };
    return { status: "link_shown", hint: "Only a link to Settings is shown. This is not available through chat.", card };
  },
};
