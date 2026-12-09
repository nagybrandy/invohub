// app/api/admin/company-directory-exclusions+api.ts
// Admin: the C3 opt-out list of the shared company directory. A company asks
// (via the adatkezelés contact) to be left out; an admin records it here.
//   GET                      list
//   POST {taxNumber}         exclude (and delete the cached row)
//   DELETE ?taxNumber=…      lift the exclusion
import { requireAdminWithStepUp } from "@/lib/admin/step-up";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { excludeFromDirectory, includeInDirectory, listExclusions } from "@/lib/company/exclusions";

async function admin(request: Request) {
  const session = await requireSession(request);
  if (!session) return { denied: unauthorizedResponse() };
  const denied = await requireAdminWithStepUp(session);
  if (denied) return { denied };
  return { session };
}

const invalid = () => jsonResponse({ error: "invalid_tax_number" }, 400);

export async function GET(request: Request) {
  const { denied } = await admin(request);
  if (denied) return denied;
  return jsonResponse({ exclusions: await listExclusions() });
}

export async function POST(request: Request) {
  const { denied, session } = await admin(request);
  if (denied) return denied;
  let taxNumber: unknown;
  try {
    taxNumber = ((await request.json()) as { taxNumber?: unknown } | null)?.taxNumber;
  } catch {
    return invalid();
  }
  if (typeof taxNumber !== "string") return invalid();
  const base = await excludeFromDirectory(taxNumber, session.user.id);
  return base ? jsonResponse({ taxNumberBase: base }) : invalid();
}

export async function DELETE(request: Request) {
  const { denied } = await admin(request);
  if (denied) return denied;
  const base = await includeInDirectory(new URL(request.url).searchParams.get("taxNumber") ?? "");
  return base ? jsonResponse({ taxNumberBase: base }) : invalid();
}
