// lib/company/providers/index.ts
// Picks the company-data provider from the server environment. Only the mock
// exists until C4 wires a licensed provider (after the owner's contract and
// the key in Vercel); the mock is refused in production so fictional rows can
// never land in the live shared directory.
import { createMockCompanyDataProvider } from "@/lib/company/providers/mock";
import type { CompanyDataProvider } from "@/lib/company/providers/types";

type Env = Record<string, string | undefined>;

export function resolveCompanyDataProvider(env: Env = process.env): CompanyDataProvider | null {
  const id = env.COMPANY_DATA_PROVIDER?.trim();
  if (id === "mock") return env.VERCEL_ENV === "production" ? null : createMockCompanyDataProvider();
  return null;
}

export type { CompanyDataProvider, ProviderCompany, ProviderPage } from "@/lib/company/providers/types";
