// lib/assistant/tools/validate.ts
// Tiny strict object validator for tool input (zod is not a direct dependency).
// Unknown fields are REJECTED (plan §2.3): a model that tries to pass `userId`
// or any other extra field gets an error, not a silent ignore.
export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

type FieldSpec =
  | { type: "string"; required?: boolean; min?: number; max?: number; pattern?: RegExp }
  | { type: "integer"; required?: boolean; min?: number; max?: number }
  | { type: "number"; required?: boolean; min?: number; max?: number; oneOf?: readonly number[] }
  | { type: "enum"; required?: boolean; values: readonly string[] }
  | { type: "boolean"; required?: boolean }
  | { type: "date"; required?: boolean }
  | { type: "array"; required?: boolean; max: number; item: Record<string, FieldSpec> };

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
      if (field.pattern && !field.pattern.test(trimmed)) return { ok: false, error: `${key} has an invalid format.` };
      out[key] = trimmed;
    } else if (field.type === "integer") {
      if (typeof value !== "number" || !Number.isInteger(value)) return { ok: false, error: `${key} must be an integer.` };
      if (field.min !== undefined && value < field.min) return { ok: false, error: `${key} is too small.` };
      if (field.max !== undefined && value > field.max) return { ok: false, error: `${key} is too large.` };
      out[key] = value;
    } else if (field.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) return { ok: false, error: `${key} must be a number.` };
      if (field.min !== undefined && value < field.min) return { ok: false, error: `${key} is too small.` };
      if (field.max !== undefined && value > field.max) return { ok: false, error: `${key} is too large.` };
      if (field.oneOf && !field.oneOf.includes(value)) return { ok: false, error: `${key} must be one of: ${field.oneOf.join(", ")}.` };
      out[key] = value;
    } else if (field.type === "boolean") {
      if (typeof value !== "boolean") return { ok: false, error: `${key} must be true or false.` };
      out[key] = value;
    } else if (field.type === "date") {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
        return { ok: false, error: `${key} must be a YYYY-MM-DD date.` };
      }
      out[key] = value;
    } else if (field.type === "array") {
      if (!Array.isArray(value)) return { ok: false, error: `${key} must be an array.` };
      if (value.length > field.max) return { ok: false, error: `${key} has too many entries.` };
      const items: unknown[] = [];
      for (const [i, entry] of value.entries()) {
        const parsed = parseStrictObject<unknown>(entry, field.item);
        if (!parsed.ok) return { ok: false, error: `${key}[${i}]: ${parsed.error}` };
        items.push(parsed.value);
      }
      out[key] = items;
    } else {
      if (typeof value !== "string" || !field.values.includes(value)) {
        return { ok: false, error: `${key} must be one of: ${field.values.join(", ")}.` };
      }
      out[key] = value;
    }
  }
  return { ok: true, value: out as T };
}
