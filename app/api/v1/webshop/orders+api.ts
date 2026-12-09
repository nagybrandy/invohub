// app/api/v1/webshop/orders+api.ts
// Webshop order intake (W1, backend only).
//   POST - one order -> DRAFT invoice by default (auto-finalize only behind
//          WEBSHOP_AUTO_FINALIZE_ENABLED, see lib/webshop/decide.ts).
//          Permanently idempotent on (connection, order id); the connection
//          is resolved from the API key, never from the payload.
//   GET  - minimal listing of the key's webshop orders (default: drafts).
// Restricted keys need the `webshop:orders` scope.
import { jsonApiResponse, requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { defaultProcessDeps } from "@/lib/webshop/default-deps";
import { MAX_WEBSHOP_BODY_BYTES, validateWebshopOrder } from "@/lib/webshop/order-schema";
import { processWebshopOrder } from "@/lib/webshop/process-order";
import { findConnectionByApiKeyId, webshopStore } from "@/lib/webshop/store";
import type { LinkState } from "@/lib/webshop/store-types";
import { REASON_CODES } from "@/lib/webshop/types";

const LIST_STATES: LinkState[] = ["processing", "finalized", "draft", "discarded"];
const LIST_DEFAULT_LIMIT = 50;
const LIST_MAX_LIMIT = 100;

function intParam(url: URL, name: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(url.searchParams.get(name) ?? "", 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(Math.max(min, parsed), max);
}

/** Resolves the key's connection; only restricted webshop-scoped keys may be bound to one. */
async function connectionForKey(apiKey: { id: string; scopes?: string[] | null }) {
  if (!isWebshopKeyScopes(apiKey.scopes ?? null)) return null;
  return findConnectionByApiKeyId(apiKey.id);
}

function noConnection() {
  return jsonApiResponse(
    { error: "This API key has no webshop connection.", code: "noWebshopConnection" },
    403
  );
}

function disabled() {
  return jsonApiResponse({ error: "This webshop connection is disabled.", code: "connectionDisabled" }, 403);
}

export async function POST(request: Request) {
  const auth = await requireApiKeyForV1(request, { scope: "webshop:orders" });
  if (!auth.ok) return auth.response;

  const connection = await connectionForKey(auth.apiKey);
  if (!connection) return noConnection();
  if (connection.status === "disabled") return disabled();

  // Reject on the declared length before buffering the body.
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_WEBSHOP_BODY_BYTES) {
    return jsonApiResponse({ error: "Payload too large.", code: "payloadTooLarge" }, 413);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_WEBSHOP_BODY_BYTES) {
    return jsonApiResponse({ error: "Payload too large.", code: "payloadTooLarge" }, 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonApiResponse({ error: "Invalid JSON body.", code: "invalidJson" }, 400);
  }

  const parsed = validateWebshopOrder(body);
  if (!parsed.ok) {
    if (parsed.unsupportedSchemaVersion) {
      return jsonApiResponse({ error: "Unsupported schemaVersion.", code: "unsupportedSchemaVersion" }, 400);
    }
    return jsonApiResponse(
      { error: "Order payload is invalid.", code: "validationFailed", errors: parsed.errors },
      400
    );
  }

  try {
    const result = await processWebshopOrder(connection, parsed.order, defaultProcessDeps());
    return Response.json(result.body, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("[webshop orders]", error);
    return jsonApiResponse({ error: "Failed to process the order.", code: "internalError" }, 500);
  }
}

export async function GET(request: Request) {
  const auth = await requireApiKeyForV1(request, { scope: "webshop:orders" });
  if (!auth.ok) return auth.response;

  const connection = await connectionForKey(auth.apiKey);
  if (!connection) return noConnection();
  if (connection.status === "disabled") return disabled();

  const url = new URL(request.url);
  const stateParam = url.searchParams.get("state") ?? "draft";
  if (!(LIST_STATES as string[]).includes(stateParam)) {
    return jsonApiResponse({ error: "Unknown state filter.", code: "validationFailed" }, 400);
  }
  const reason = url.searchParams.get("reason") || undefined;
  if (reason && !(REASON_CODES as readonly string[]).includes(reason)) {
    return jsonApiResponse({ error: "Unknown reason filter.", code: "validationFailed" }, 400);
  }
  const limit = intParam(url, "limit", LIST_DEFAULT_LIMIT, 1, LIST_MAX_LIMIT);
  const offset = intParam(url, "offset", 0, 0, Number.MAX_SAFE_INTEGER);

  const result = await webshopStore.list(connection.userId, {
    connectionId: connection.id,
    state: stateParam as LinkState,
    reason,
    limit,
    offset,
  });
  // Never expose the owner's userId (or other internals) to the plugin.
  const items = result.items.map(({ userId: _userId, ...rest }) => rest);
  return jsonApiResponse({ items, total: result.total, limit, offset });
}
