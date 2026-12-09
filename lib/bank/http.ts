// lib/bank/http.ts
// Shared helpers for the /api/bank routes.
import { jsonResponse } from "@/lib/api/session";
import type { Actor } from "@/lib/bank/reconcile";
import { BankError } from "@/lib/bank/types";

/** The real signed-in person (not the selected billing account) is the actor. */
export function actorOf(session: { user: { id: string }; scope?: { actorId: string } }): Actor {
  return { type: "user", userId: session.scope?.actorId ?? session.user.id };
}

/** Maps domain errors to JSON; unknown errors become a generic 500 with no internals. */
export function bankErrorResponse(e: unknown): Response {
  if (e instanceof BankError) {
    return jsonResponse({ error: e.code, detail: e.message === e.code ? undefined : e.message }, e.status);
  }
  console.error("[bank] unexpected error", e instanceof Error ? e.message : e);
  return jsonResponse({ error: "internal_error" }, 500);
}
