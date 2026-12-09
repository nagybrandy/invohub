// lib/api/client.ts
// Authenticated fetch wrapper for Expo web + native (cookies / credentials).
import { getAuthBaseUrl } from "@/lib/auth-url";
import { ACTIVE_ACCOUNT_HEADER, SELF_ACCOUNT } from "@/lib/workspaces/active-account";
import { getActiveAccountId } from "@/lib/workspaces/active-client";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The error's machine-readable `code`, when the API sent one (e.g. `notProforma`, `alreadyConverted`). */
    readonly code?: string,
    /** The full parsed JSON body, when the response had one — lets callers read fields beyond `error`/`code` (e.g. `invoice` on a 409). */
    readonly body?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const base = getAuthBaseUrl();
  // A FormData body needs fetch to set its own multipart Content-Type (boundary).
  const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const response = await fetch(`${base}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      // Which billing account the person is working in (null = their own).
      // Always explicit ("self" for the own account): the cookie is shared by
      // every tab, so a request without a header could land in the account
      // another tab selected.
      [ACTIVE_ACCOUNT_HEADER]: getActiveAccountId() ?? SELF_ACCOUNT,
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      [key: string]: unknown;
    };
    throw new ApiError(body.error ?? response.statusText, response.status, body.code, body);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

/** Fetch binary response (e.g. invoice PDF) with session cookies. */
export async function apiFetchBlob(path: string): Promise<Blob> {
  const base = getAuthBaseUrl();
  const response = await fetch(`${base}${path}`, {
    credentials: "include",
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? response.statusText, response.status);
  }

  return response.blob();
}

export function invoicePdfUrl(invoiceId: string): string {
  return `${getAuthBaseUrl()}/api/invoices/${invoiceId}/pdf`;
}
