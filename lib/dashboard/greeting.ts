// lib/dashboard/greeting.ts
// Főoldal title (owner request 2026-12-09): "Üdvözlünk, {name}" with the signed-in user's
// name; without a usable name it stays the plain page name ("Főoldal").
export function greetingName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean === "" || clean.includes("@")) return null; // an e-mail is not a name
  return clean.length > 40 ? `${clean.slice(0, 39)}…` : clean;
}

export function homeTitle(name: unknown, t: (key: string, opts?: Record<string, unknown>) => string): string {
  const n = greetingName(name);
  return n ? t("home.greeting", { name: n }) : t("nav.dashboard");
}
