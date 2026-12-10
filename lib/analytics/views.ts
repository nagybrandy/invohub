// lib/analytics/views.ts
// Turns a URL path into a coarse, id-free view category (plan 2026-12-09
// §3.2). Never returns the path itself, so ids in URLs are never stored.
export type PageCategory = "landing" | "pricing" | "blog" | "legal" | "docs" | "auth" | "other";
export type ScreenCategory =
  | "dashboard"
  | "invoices"
  | "invoice_new"
  | "invoice_detail"
  | "bank"
  | "recurring"
  | "receipts"
  | "clients"
  | "products"
  | "settings"
  | "admin"
  | "onboarding"
  | "import_export"
  | "other";

export type ViewClass = { kind: "page"; page: PageCategory } | { kind: "screen"; screen: ScreenCategory };

const LEGAL = new Set(["aszf", "adatkezeles", "cookie-tajekoztato", "impresszum"]);
const AUTH = new Set(["login", "forgot-password", "reset-password", "invite"]);

export function classifyView(rawPath: string): ViewClass {
  const path = rawPath.split(/[?#]/)[0];
  const [a = "", b = "", c = ""] = path.split("/").filter(Boolean);
  if (!a) return { kind: "page", page: "landing" };
  if (a === "arak" || a === "pricing") return { kind: "page", page: "pricing" };
  if (a === "blog") return { kind: "page", page: "blog" };
  if (LEGAL.has(a)) return { kind: "page", page: "legal" };
  if (a === "developers") return { kind: "page", page: "docs" };
  if (AUTH.has(a)) return { kind: "page", page: "auth" };

  const screen = (s: ScreenCategory): ViewClass => ({ kind: "screen", screen: s });
  switch (a) {
    case "dashboard":
      return screen("dashboard");
    case "invoices":
      if (!b) return screen("invoices");
      if (b === "new") return screen("invoice_new");
      if (b === "bank") return screen("bank");
      if (b === "recurring") return screen("recurring");
      return screen(c === "edit" ? "invoice_new" : "invoice_detail");
    case "receipts":
      return screen("receipts");
    case "clients":
      return screen("clients");
    case "products":
      return screen("products");
    case "settings":
    case "email-editor":
      return screen("settings");
    case "admin":
      return screen("admin");
    case "onboarding":
      return screen("onboarding");
    case "import":
    case "export":
    case "bulk":
      return screen("import_export");
    default:
      return { kind: "page", page: "other" };
  }
}

export type UtmSource = "google" | "facebook" | "linkedin" | "newsletter" | "partner" | "other";

export function utmSourceOf(raw: unknown): UtmSource | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const v = raw.trim().toLowerCase();
  if (v.includes("google")) return "google";
  if (v === "fb" || v.includes("facebook") || v.includes("instagram") || v === "ig") return "facebook";
  if (v.includes("linkedin")) return "linkedin";
  if (v.includes("newsletter") || v.includes("email") || v.includes("hirlevel")) return "newsletter";
  if (v.includes("partner") || v.includes("digitalconto")) return "partner";
  return "other";
}
