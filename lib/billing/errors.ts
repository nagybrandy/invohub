// lib/billing/errors.ts
// Dependency-free billing errors, so API routes can import them without
// pulling @/db in transitively (same pattern as lib/invoices/errors.ts).
import { PLAN_LIMIT_REACHED } from "@/lib/billing/plan-codes";

/** 402: a new document would exceed the plan's monthly limit. Storno/helyesbítő never raise this. */
export class PlanLimitReachedError extends Error {
  readonly code = PLAN_LIMIT_REACHED;
  readonly status = 402 as const;
  readonly limit: number;
  constructor(limit: number) {
    super(`Monthly document limit (${limit}) of the current plan reached.`);
    this.name = "PlanLimitReachedError";
    this.limit = limit;
  }
}

/** JSON body + status for routes translating the error. */
export function planLimitResponse(error: PlanLimitReachedError): Response {
  return Response.json({ error: error.message, code: error.code, limit: error.limit }, { status: 402 });
}
