// app/api/billing/status+api.ts
// GET -> the subscription screen payload (plan, state, usage, flags). Readable
// by every role of the account; only owner/admin get canManage. Never 503:
// without Stripe keys it answers `configured: false`. Returns no secrets.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { canChangeBilling } from "@/lib/billing/route-helpers";
import { getBillingAccount, getSubscriptionByUser } from "@/lib/billing/store";
import { deriveBillingView } from "@/lib/billing/view";
import { countAiMessagesThisMonth } from "@/lib/assistant/store";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const userId = session.user.id;
  const [account, row] = await Promise.all([getBillingAccount(userId), getSubscriptionByUser(userId)]);
  if (!account) return jsonResponse({ error: "Account not found.", code: "accountNotFound" }, 404);

  // Best effort: the usage line is informational and must never break the screen.
  const aiMessagesUsed = await countAiMessagesThisMonth(userId).catch(() => undefined);
  const view = deriveBillingView(account, { canManage: canChangeBilling(session), hasCustomer: Boolean(row?.stripeCustomerId), aiMessagesUsed });
  const res = jsonResponse(view);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
