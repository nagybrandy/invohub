// lib/auth.ts
// Better Auth server instance: Drizzle/Neon adapter, email+password, Expo plugin. Runs inside the Expo API route.
import { trackSessionCreated, trackSignup } from "@/lib/analytics/auth-events";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { expo } from "@better-auth/expo";
import { db } from "@/db";
import { schema } from "@/db/schema";
import { authUserAdditionalFields } from "@/lib/auth-user-fields";
import { resolveSignupRole } from "@/lib/auth-signup-role";
import { APIError } from "better-auth/api";
import { acceptTermsOnSignup, stripTermsFromUpdate } from "@/lib/auth-terms";
import { getAuthTrustedOrigins } from "@/lib/auth-trusted-origins";
import {
  blockUserHardDelete,
  makeClosedAccountSessionGuard,
} from "@/lib/account/auth-guards";
import { isAccountClosed } from "@/lib/account/closure";
import { buildPasswordResetEmail, PASSWORD_RESET_TOKEN_TTL_SECONDS } from "@/lib/auth-reset-email";
import { sendEmail } from "@/lib/email/send";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  secret: process.env.BETTER_AUTH_SECRET,
  // When unset, Better Auth derives the origin from each request (localhost in dev, deployed URL in prod).
  ...(process.env.BETTER_AUTH_URL ? { baseURL: process.env.BETTER_AUTH_URL } : {}),
  emailAndPassword: {
    enabled: true,
    // "Elfelejtett jelszó?": Better Auth mails a one-hour link; the page it
    // lands on (app/reset-password.tsx) calls resetPassword with the token.
    resetPasswordTokenExpiresIn: PASSWORD_RESET_TOKEN_TTL_SECONDS,
    sendResetPassword: async ({ user, url }) => {
      const mail = buildPasswordResetEmail({ url, name: user.name });
      const result = await sendEmail({ to: user.email, ...mail });
      if (!result.ok) throw new Error(result.error ?? "Password reset e-mail could not be sent.");
    },
  },
  user: {
    additionalFields: authUserAdditionalFields,
    // Invoice retention (Áfa tv. 179. §, Számv. tv. 169. § (2)): the user row
    // must never be hard-deleted — every FK from `user` cascades into issued
    // invoices. /delete-user stays disabled (404); if someone ever enables
    // it, beforeDelete still refuses. Account deletion = closeAccount()
    // (lib/account/closure.ts), exposed via the admin API.
    deleteUser: {
      enabled: false,
      beforeDelete: blockUserHardDelete,
    },
  },
  databaseHooks: {
    user: {
      create: {
        // The ONLY place `role` is ever set from client input. `signupRole`
        // is client-suppliable (see lib/auth-user-fields.ts), but is clamped
        // to "entrepreneur" | "accountant" here before it can touch `role` —
        // so a signup payload can never set role:"admin", even though the
        // picker on the signup screen now works again.
        before: async (user) => {
          // No account without ÁSZF acceptance (lib/auth-terms.ts); the stored
          // time is the server's, never the client's.
          const terms = acceptTermsOnSignup(user as typeof user & { termsAcceptedAt?: unknown });
          if (!terms.ok) {
            throw new APIError("BAD_REQUEST", { message: "Accept the terms to register.", code: terms.code });
          }
          const resolved = resolveSignupRole((user as { signupRole?: unknown }).signupRole);
          return { data: { ...terms.data, role: resolved, signupRole: resolved } };
        },
        after: async (user) => trackSignup(user as never),
      },
      update: {
        before: async (update) => ({ data: stripTermsFromUpdate(update as Record<string, unknown>) }),
      },
      // Backstop for any adapter-level user delete (plugins, callbacks).
      delete: {
        before: blockUserHardDelete,
      },
    },
    session: {
      create: {
        // A closed account can never get a new session.
        before: makeClosedAccountSessionGuard(isAccountClosed),
        after: async (session) => trackSessionCreated(session as never),
      },
    },
  },
  trustedOrigins: getAuthTrustedOrigins(),
  plugins: [expo()],
});
