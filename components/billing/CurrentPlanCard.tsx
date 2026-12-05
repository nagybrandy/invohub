// components/billing/CurrentPlanCard.tsx
// "Jelenlegi csomag": plan name, status chip, price line, one context line and
// (owner/admin only) one action. Every state of spec §3.1.
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Button, ButtonSpinner, ButtonText } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import { grossOf } from "@/lib/billing/comparison";
import { currentPlanAction } from "@/lib/billing/cta";
import { formatBillingDate, formatHuf } from "@/lib/billing/format";
import { PLANS } from "@/lib/billing/plans";
import type { BillingStatus } from "@/lib/billing/view";
import { type } from "@/lib/ui/type";

const CHIP = {
  ok: "bg-ok-wash text-ok",
  warn: "bg-warn-wash text-warn",
  err: "bg-err-wash text-err",
  info: "bg-primary-wash text-primary-ink",
  neutral: "bg-neutral-wash text-ink",
} as const;

export function Chip({ tone, children, testID }: { tone: keyof typeof CHIP; children: React.ReactNode; testID?: string }) {
  return (
    <Text testID={testID} className={`self-start rounded-pill px-2.5 py-1 text-xs font-bold ${CHIP[tone]}`}>
      {children}
    </Text>
  );
}

export function CurrentPlanCard({
  status,
  pending,
  onPortal,
  onCompare,
  native = false,
}: {
  status: BillingStatus;
  /** The in-flight action key (null = idle). */
  pending: string | null;
  onPortal: () => void;
  onCompare: () => void;
  native?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n?.language ?? "hu";
  const { state } = status;
  const date = (iso: string | null) => (iso ? formatBillingDate(iso, lang) : "");

  const showsFree = state === "free" || state === "pastDueExpired";
  const planName = state === "grandfathered" ? t("subscription.plans.beta") : t(`subscription.plans.${showsFree ? "free" : status.plan}`);

  const chips: React.ReactNode[] = [];
  if (state === "free" || state === "active") chips.push(<Chip key="a" tone="ok" testID="plan-chip-active">{t("subscription.chip.active")}</Chip>);
  if (state === "active" && status.interval === "yearly") chips.push(<Chip key="y" tone="info" testID="plan-chip-yearly">{t("subscription.chip.yearly")}</Chip>);
  if (state === "canceling") chips.push(<Chip key="c" tone="neutral" testID="plan-chip-canceled">{t("subscription.chip.canceled")}</Chip>);
  if (state === "pastDueGrace") chips.push(<Chip key="p" tone="warn" testID="plan-chip-pastDue">{t("subscription.chip.pastDue")}</Chip>);
  if (state === "pastDueExpired") {
    const plan = status.subscribedPlan ? t(`subscription.plans.${status.subscribedPlan}`) : "";
    chips.push(<Chip key="s" tone="err" testID="plan-chip-suspended">{t("subscription.chip.suspended", { plan })}</Chip>);
  }
  if (state === "grandfathered") chips.push(<Chip key="b" tone="info" testID="plan-chip-beta">{t("subscription.chip.beta")}</Chip>);

  let price: string;
  let gross: string | null = null;
  if (state === "grandfathered") price = t("subscription.price.betaFree");
  else if (showsFree) price = t("subscription.price.free");
  else {
    const interval = status.interval ?? "monthly";
    const net = PLANS[status.plan].price[interval];
    price = t(`subscription.price.${interval}`, { net: formatHuf(net) });
    gross = t("subscription.price.gross", { gross: formatHuf(grossOf(net)) });
  }

  let context = "";
  if (state === "active") {
    context = t(status.interval === "yearly" ? "subscription.context.renews" : "subscription.context.nextCharge", { date: date(status.currentPeriodEnd) });
  } else if (state === "canceling") context = t("subscription.context.activeUntil", { date: date(status.currentPeriodEnd) });
  else if (state === "pastDueGrace") context = t("subscription.context.graceEnds", { date: date(status.graceEndsAt) });
  else if (state === "grandfathered") context = t("subscription.beta.body");
  else {
    const l = PLANS.free.limits;
    context = t("subscription.context.freeLimits", { docs: l.documentsPerMonth, users: l.users, accounts: l.billingAccounts });
  }

  const action = native ? "none" : currentPlanAction(status);
  const busy = pending === "portal";
  const anyPending = pending !== null;
  const portalActions = new Set(["manage", "resume", "updatePayment"]);

  return (
    <Box testID="subscription-current-plan" className="gap-4 tab:flex-row tab:items-start tab:justify-between">
      <Box className="min-w-0 flex-1 gap-2">
        <Box className="flex-row flex-wrap items-center gap-2">
          <Heading accessibilityRole="header" className="font-heading text-[28px] font-bold leading-[1.1] text-ink">
            {planName}
          </Heading>
          {chips}
        </Box>
        <Text testID="plan-price" className="font-heading text-[22px] font-bold text-ink">
          {price}
        </Text>
        {gross ? <Text className={type.meta}>{gross}</Text> : null}
        <Text testID="plan-context" className={type.meta}>
          {context}
        </Text>
      </Box>
      {action !== "none" ? (
        <Box className="w-full tab:w-auto">
          <Button
            testID={`plan-action-${action}`}
            variant={action === "updatePayment" ? "primary" : action === "compare" ? "primary" : "secondary"}
            size="form"
            isDisabled={anyPending}
            accessibilityState={{ busy, disabled: anyPending }}
            accessibilityLabel={portalActions.has(action) ? `${t(`subscription.action.${action}`)} ${t("subscription.action.external")}` : undefined}
            onPress={portalActions.has(action) ? onPortal : onCompare}
          >
            {busy ? <ButtonSpinner /> : null}
            <ButtonText>{busy ? t("subscription.action.redirecting") : t(`subscription.action.${action}`)}</ButtonText>
          </Button>
        </Box>
      ) : null}
    </Box>
  );
}
