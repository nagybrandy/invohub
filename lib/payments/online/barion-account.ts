// lib/payments/online/barion-account.ts
// Settings side of Barion: save/disconnect the issuer's own Barion shop and
// describe its state. The POSKey is sealed before it touches the database and
// is never returned.
import { isBarionConfigured, sealBarionPosKey, validateBarionCredentials, type BarionCredentialsInput } from "@/lib/payments/online/barion";
import { deletePaymentAccount, getPaymentAccount, savePaymentAccount, type OnlinePaymentAccountRow } from "@/lib/payments/online/store";

export type BarionStatus = {
  configured: boolean;
  connected: boolean;
  enabled: boolean;
  /** The Barion wallet e-mail payments go to (not secret). */
  payee: string | null;
  active: boolean;
};

export function barionStatusFromAccount(row: OnlinePaymentAccountRow | null, configured: boolean): BarionStatus {
  const connected = Boolean(row?.secret);
  const enabled = connected ? Boolean(row?.enabled) : false;
  return { configured, connected, enabled, payee: connected ? row!.externalAccountId : null, active: configured && connected && enabled };
}

export async function getBarionStatus(userId: string): Promise<BarionStatus> {
  return barionStatusFromAccount(await getPaymentAccount(userId, "barion"), isBarionConfigured());
}

export type SaveBarionResult = { ok: true } | { ok: false; code: "notConfigured" } | { ok: false; code: "invalid"; field: "posKey" | "payee" };

export async function saveBarionAccount(userId: string, input: Partial<BarionCredentialsInput>): Promise<SaveBarionResult> {
  if (!isBarionConfigured()) return { ok: false, code: "notConfigured" };
  const checked = validateBarionCredentials(input);
  if (!checked.ok) return { ok: false, code: "invalid", field: checked.field };
  await savePaymentAccount(userId, "barion", checked.value.payee, {
    secret: sealBarionPosKey(checked.value.posKey, userId),
    enabled: true,
    chargesEnabled: true,
    detailsSubmitted: true,
  });
  return { ok: true };
}

export async function setBarionEnabled(userId: string, enabled: boolean): Promise<boolean> {
  const row = await getPaymentAccount(userId, "barion");
  if (!row?.secret) return false;
  await savePaymentAccount(userId, "barion", row.externalAccountId, { enabled });
  return true;
}

export const disconnectBarion = (userId: string) => deletePaymentAccount(userId, "barion");
