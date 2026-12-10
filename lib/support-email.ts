// lib/support-email.ts
// The public support address, if the deploy configured one. There is no
// default: callers hide their "write to us" link when this returns null.

export function getSupportEmail(): string | null {
  const raw = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim();
  if (!raw) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : null;
}
