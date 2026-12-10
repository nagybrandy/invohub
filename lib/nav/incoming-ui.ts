// lib/nav/incoming-ui.ts
// Pure helpers for the Bejövő számlák screen.

const KNOWN_ERRORS = new Set(["navDemoMode", "navOwnCredentialsRequired", "navCredentials", "navUnavailable"]);

/** i18n key for a failed NAV sync (the API's 409/502 `code`). */
export function incomingSyncErrorKey(code: string | undefined): string {
  return `invoices.incoming.errors.${code && KNOWN_ERRORS.has(code) ? code : "generic"}`;
}

/** Newest issue date first, then supplier name. */
export function sortIncoming<T extends { issueDate: string; supplierName: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.issueDate === b.issueDate ? a.supplierName.localeCompare(b.supplierName) : a.issueDate < b.issueDate ? 1 : -1));
}
