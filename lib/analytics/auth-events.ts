// lib/analytics/auth-events.ts
// Better Auth databaseHooks (lib/auth.ts) -> analytics. Only ids and the
// clamped signup role; never e-mail, name, IP or user agent.
import { track } from "@/lib/analytics/track";

export async function trackSignup(user: { id: string; signupRole?: unknown } & Record<string, unknown>): Promise<void> {
  try {
    const signupRole = user.signupRole === "accountant" ? "accountant" : "entrepreneur";
    await track("signup", { userId: user.id }, { signupRole });
  } catch {
    // analytics never affects sign-up
  }
}

export async function trackSessionCreated(session: { userId: string } & Record<string, unknown>): Promise<void> {
  try {
    await track("login", { userId: session.userId });
  } catch {
    // analytics never affects sign-in
  }
}
