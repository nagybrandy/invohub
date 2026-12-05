// app/api/v1/webshop/taxpayer-lookup+api.ts
// POST - adószám lookup for the shop's checkout (scope webshop:taxpayer).
// Local format/checksum first, then the cached NAV lookup with the seller's own
// credentials; 5 s timeout; its own 30/min limit per key. Company details are
// returned only for ORGANIZATION taxpayers (see lib/webshop/taxpayer-lookup.ts).
// The tax number is never logged.
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { checkRateLimit } from "@/lib/api/rate-limit";
import { jsonNoStore } from "@/lib/webshop/no-store";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { getCompanyByUserId } from "@/lib/companies/service";
import { companyDirectory } from "@/lib/company/directory";
import { lookupCompanyByTaxNumber } from "@/lib/company/lookup";
import { isNavProductionEnabled } from "@/lib/nav/environment";
import { lookupTaxpayerForShop } from "@/lib/webshop/taxpayer-lookup";
import { findConnectionByApiKeyId } from "@/lib/webshop/store";

const LIMIT = 30;
const WINDOW_MS = 60_000;

export async function POST(request: Request) {
  const auth = await requireApiKeyForV1(request, { scope: "webshop:taxpayer" });
  if (!auth.ok) return auth.response;

  const connection = isWebshopKeyScopes(auth.apiKey.scopes ?? null) ? await findConnectionByApiKeyId(auth.apiKey.id) : null;
  if (!connection) {
    return jsonNoStore({ error: "This API key has no webshop connection.", code: "noWebshopConnection" }, 403);
  }
  if (connection.status === "disabled") {
    return jsonNoStore({ error: "This webshop connection is disabled.", code: "connectionDisabled" }, 403);
  }

  const limited = checkRateLimit(`webshop-taxpayer:${auth.apiKey.id}`, LIMIT, WINDOW_MS);
  if (!limited.allowed) {
    return jsonNoStore(
      { error: "Rate limit exceeded. Try again later.", code: "rateLimited" },
      429,
      { "Retry-After": String(Math.max(1, limited.retryAfterSeconds)) }
    );
  }

  const body = (await request.json().catch(() => null)) as { taxNumber?: unknown } | null;
  if (!body || typeof body.taxNumber !== "string" || body.taxNumber.length > 64) {
    return jsonNoStore({ error: "taxNumber is required.", code: "validationFailed" }, 400);
  }

  const company = await getCompanyByUserId(connection.userId);
  const result = await lookupTaxpayerForShop(body.taxNumber, {
    lookup: (normalized) =>
      lookupCompanyByTaxNumber(normalized, company, {
        directory: companyDirectory,
        allowProduction: isNavProductionEnabled(),
      }),
  });
  return jsonNoStore(result);
}
