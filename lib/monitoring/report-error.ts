// lib/monitoring/report-error.ts
// Minimal error reporter: ONE structured JSON line on console.error, which
// Vercel runtime logs index. No vendor, no network. Never throws.

const SENSITIVE_KEY = /password|secret|token|key|authorization|cookie|email|taxNumber|adoszam/i;
const MAX_STRING = 200;
const MAX_DEPTH = 4;
const STACK_LINES = 6;

function sanitize(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return String(typeof value);
  if (seen.has(value)) return "[circular]";
  if (depth >= MAX_DEPTH) return "[truncated]";
  seen.add(value);
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((v) => sanitize(v, depth + 1, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(k)) continue;
    out[k] = sanitize(v, depth + 1, seen);
  }
  return out;
}

/** Short, PII-light description of an error for logs and the owner summary. */
export function describeError(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    return { name: error.name || "Error", message: error.message || "" };
  }
  try {
    return { name: "NonError", message: typeof error === "string" ? error : String(error) };
  } catch {
    return { name: "NonError", message: "[unprintable]" };
  }
}

export function reportError(error: unknown, context?: Record<string, unknown>): void {
  try {
    const { name, message } = describeError(error);
    const stack =
      error instanceof Error && typeof error.stack === "string"
        ? error.stack.split("\n").slice(0, STACK_LINES).join("\n")
        : undefined;
    const ctx = (context && typeof context === "object" ? context : {}) as Record<string, unknown>;
    const { source, ...rest } = ctx;
    const line = {
      level: "error",
      timestamp: new Date().toISOString(),
      source: typeof source === "string" ? source : "unknown",
      errorName: name,
      message: sanitize(message, 0, new WeakSet()),
      stack,
      context: sanitize(rest, 0, new WeakSet()),
    };
    console.error(JSON.stringify(line));
  } catch {
    // Reporting must never break the caller.
  }
}
