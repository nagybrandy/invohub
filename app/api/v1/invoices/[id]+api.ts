// app/api/v1/invoices/[id]+api.ts
// External API: read/update/delete a single invoice with API key auth,
// scoped to the key's userId — another user's invoice id is always a 404,
// never a 403 (no existence leak). PATCH/DELETE are draft-only (409
// otherwise): a finalized document keeps its continuous number forever.
import {
  jsonApiResponse,
  requireApiKeyForV1,
} from "@/lib/api/api-key-auth";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import {
  updateDraftInvoiceFromPayload,
  type ExternalInvoiceInput,
} from "@/lib/invoices/create-from-payload";
import { deleteDraftInvoiceById, getInvoiceById } from "@/lib/invoices/service";
import { vatChoiceErrorBody } from "@/lib/invoices/errors";
import { autoSubmitToNavOnFinalize } from "@/lib/nav/auto-submit";

type Params = { id: string };

export async function GET(
  request: Request,
  { params }: { params: Promise<Params> }
) {
  const auth = await requireApiKeyForV1(request);
  if (!auth.ok) return auth.response;

  const id = await resolveIdParam(request, params);
  const invoice = await getInvoiceById(auth.userId, id);
  if (!invoice) {
    return jsonApiResponse({ error: "Invoice not found." }, 404);
  }

  return jsonApiResponse({ invoice });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<Params> }
) {
  const auth = await requireApiKeyForV1(request);
  if (!auth.ok) return auth.response;

  const id = await resolveIdParam(request, params);

  let body: Partial<ExternalInvoiceInput>;
  try {
    body = (await request.json()) as Partial<ExternalInvoiceInput>;
  } catch {
    return jsonApiResponse({ error: "Invalid JSON body." }, 400);
  }

  const result = await updateDraftInvoiceFromPayload(auth.userId, id, body);
  if (!result.ok) {
    if (result.reason === "not_found") {
      return jsonApiResponse({ error: "Invoice not found." }, 404);
    }
    if (result.reason === "not_draft") {
      return jsonApiResponse(
        { error: "Only a draft invoice can be updated.", code: "notDraft" },
        409
      );
    }
    if (result.reason === "buyer_address_missing") {
      return jsonApiResponse(
        {
          error:
            "Buyer name and address (clientZipCode, clientCity, clientAddress) are required to finalize an invoice.",
          code: "buyerAddressMissing",
        },
        422
      );
    }
    if (result.reason === "eu_buyer_vat_missing") {
      return jsonApiResponse(
        { error: "EUFAD37/KBAET lines require the buyer's EU VAT number.", code: "euBuyerVatNumberMissing" },
        422
      );
    }
    if (result.reason === "legacy_vat_category") {
      return jsonApiResponse(
        {
          error: "A line uses the retired AHK VAT category; choose a valid NAV code (e.g. KBAET, EUFAD37 or ATK).",
          code: "legacyVatCategory",
        },
        422
      );
    }
    if (result.reason === "fulfillment_date_required") {
      return jsonApiResponse(
        {
          error: "The fulfillment date (teljesítés dátuma) is required to issue this invoice.",
          code: "fulfillment_date_required",
        },
        422
      );
    }
    if (result.reason === "plan_limit_reached") {
      return jsonApiResponse({ error: "Monthly document limit of the current plan reached.", code: "planLimitReached", limit: result.limit }, 402);
    }
    if (result.reason === "company_profile_incomplete") {
      return jsonApiResponse(
        {
          error: "Company profile is incomplete.",
          code: "companyProfileIncomplete",
          missingFields: result.missingFields,
        },
        422
      );
    }
    if (result.reason === "vat_choice_not_allowed") {
      return jsonApiResponse(vatChoiceErrorBody(result), 422);
    }
    return jsonApiResponse({ error: result.message, code: "validationError" }, 400);
  }

  // Only a draft is ever updated here, so a non-draft result means this
  // PATCH finalized it (body.status): report to NAV when configured.
  const nav = await autoSubmitToNavOnFinalize(auth.userId, null, result.invoice);
  return jsonApiResponse({ invoice: result.invoice, nav });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<Params> }
) {
  const auth = await requireApiKeyForV1(request);
  if (!auth.ok) return auth.response;

  const id = await resolveIdParam(request, params);
  const result = await deleteDraftInvoiceById(auth.userId, id);

  if (result === "not_found") {
    return jsonApiResponse({ error: "Invoice not found." }, 404);
  }
  if (result === "not_draft") {
    return jsonApiResponse(
      { error: "Only a draft invoice can be deleted.", code: "notDraft" },
      409
    );
  }

  return new Response(null, { status: 204 });
}
