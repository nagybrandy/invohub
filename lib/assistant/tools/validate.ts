// lib/assistant/tools/validate.ts
// Tiny strict object validator for tool input (zod is not a direct dependency).
// Unknown fields are REJECTED (plan §2.3): a model that tries to pass `userId`
// or any other extra field gets an error, not a silent ignore.
export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

type FieldSpec =
  | { type: "string"; required?: boolean; min?: number; max?: number }
  | { type: "integer"; required?: boolean; min?: number; max?: number }
  | { type: "enum"; required?: boolean; values: readonly string[] };

export function parseStrictObject<T>(raw: unknown, spec: Record<string, FieldSpec>): ParseResult<T> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Input must be an object." };
  }
  const input = raw as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (!(key in spec)) return { ok: false, error: `Unknown field: ${key}` };
  }
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(spec)) {
    const value = input[key];
    if (value === undefined) {
      if (field.required) return { ok: false, error: `Missing required field: ${key}` };
      continue;
    }
    if (field.type === "string") {
      if (typeof value !== "string") return { ok: false, error: `${key} must be a string.` };
      const trimmed = value.trim();
      if (field.required && trimmed.length < (field.min ?? 1)) return { ok: false, error: `${key} is too short.` };
      if (field.max !== undefined && trimmed.length > field.max) return { ok: false, error: `${key} is too long.` };
      out[key] = trimmed;
    } else if (field.type === "integer") {
      if (typeof value !== "number" || !Number.isInteger(value)) return { ok: false, error: `${key} must be an integer.` };
      if (field.min !== undefined && value < field.min) return { ok: false, error: `${key} is too small.` };
      if (field.max !== undefined && value > field.max) return { ok: false, error: `${key} is too large.` };
      out[key] = value;
    } else {
      if (typeof value !== "string" || !field.values.includes(value)) {
        return { ok: false, error: `${key} must be one of: ${field.values.join(", ")}.` };
      }
      out[key] = value;
    }
  }
  return { ok: true, value: out as T };
}
