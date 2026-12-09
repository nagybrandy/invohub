// lib/company/providers/mock.ts
// Deterministic fixture provider for tests and local/preview runs. Its data is
// fictional; resolveCompanyDataProvider never offers it in production.
import type { CompanyDataProvider, ProviderCompany } from "@/lib/company/providers/types";

const at = (iso: string) => new Date(iso);

export const MOCK_PROVIDER_COMPANIES: ProviderCompany[] = [
  { taxNumber: "12345678-2-41", name: "Demo Kft.", zipCode: "1052", city: "Budapest", address: "Váci utca 1.", country: "HU", registrationNumber: "01-09-123456", legalForm: "company", status: "active", changedAt: at("2026-12-01T00:00:00Z") },
  { taxNumber: "98765432-2-43", name: "Sample Zrt.", zipCode: "1061", city: "Budapest", address: "Andrássy út 10.", country: "HU", registrationNumber: "01-10-654321", legalForm: "company", status: "active", changedAt: at("2026-12-02T00:00:00Z") },
  { taxNumber: "24681357-2-13", name: "Próba Bt.", zipCode: "2000", city: "Szentendre", address: "Fő tér 3.", country: "HU", legalForm: "company", status: "active", changedAt: at("2026-12-03T00:00:00Z") },
  { taxNumber: "13572468-1-42", name: "Minta Mihály EV", zipCode: "1111", city: "Budapest", address: "Bartók Béla út 5.", country: "HU", legalForm: "sole_proprietor", status: "active", changedAt: at("2026-12-04T00:00:00Z") },
  { taxNumber: "11223344-2-09", name: "Megszűnt Kft.", zipCode: "4024", city: "Debrecen", address: "Piac utca 7.", country: "HU", legalForm: "company", status: "dissolved", changedAt: at("2026-12-05T00:00:00Z") },
];

export function createMockCompanyDataProvider(options: { pageSize?: number } = {}): CompanyDataProvider {
  const pageSize = options.pageSize ?? 100;
  return {
    id: "mock",
    async fetchChanges({ since, cursor }) {
      const changed = MOCK_PROVIDER_COMPANIES.filter((c) => !since || c.changedAt > since);
      const start = cursor ? Number(cursor) : 0;
      const end = start + pageSize;
      return { companies: changed.slice(start, end), nextCursor: end < changed.length ? String(end) : undefined };
    },
  };
}
