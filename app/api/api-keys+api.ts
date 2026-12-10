// app/api/api-keys+api.ts
// List and create API keys for external invoice integration.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { createApiKey, listApiKeys } from "@/lib/api-keys/service";
import { assertCanUseFeature } from "@/lib/billing/enforce";
import { PlanFeatureNotIncludedError, planFeatureResponse } from "@/lib/billing/errors";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const keys = await listApiKeys(session.user.id);
  return jsonResponse({ keys });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  try {
    await assertCanUseFeature(session.user.id, "api");
  } catch (error) {
    if (error instanceof PlanFeatureNotIncludedError) return planFeatureResponse(error);
    throw error;
  }

  const body = (await request.json()) as { name?: string };
  const created = await createApiKey(session.user.id, body.name ?? "External API");
  return jsonResponse({ key: created }, 201);
}
