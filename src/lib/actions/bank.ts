"use server";

// Server Actions for the Bank page. The work is in lib/services/bank.ts; these translate the messages
// ("bank" namespace, and "transactions" for the import, which is the statement import's).
import { headers } from "next/headers";
import { getTranslations } from "@/i18n/server";
import { requireHousehold } from "@/lib/dal";
import { psuHeaders } from "@/lib/enable-banking";
import { clientIp } from "@/lib/request";
import { dismissBankTransactions, importBankTransactions, removeBankConnection, syncBanksNow } from "@/lib/services/bank";
import type { ServiceFailure } from "@/lib/services/core";
import type { ImportState } from "@/lib/actions/statement-import";

type Translator = Awaited<ReturnType<typeof getTranslations>>;

const messageOf = (failure: ServiceFailure, t: Translator, invalidKey: string) =>
  failure.code === "invalid" ? t(invalidKey) : t(failure.message.key, failure.message.params);

export type SyncState = { synced: number; failed: number; error?: undefined } | { synced?: undefined; error: string };

export async function syncBanksAction(): Promise<SyncState> {
  const ctx = await requireHousehold();
  const [t, all] = await Promise.all([getTranslations("bank"), headers()]);
  const result = await syncBanksNow(ctx, psuHeaders(await clientIp(), all.get("user-agent")));
  if (!result.ok) return { error: messageOf(result, t, "errors.invalid") };
  return result.data;
}

export async function removeBankAction(connectionId: string): Promise<{ error?: string }> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([removeBankConnection(ctx, connectionId), getTranslations("bank")]);
  return result.ok ? {} : { error: messageOf(result, t, "errors.invalid") };
}

export async function importBankAction(input: unknown): Promise<ImportState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([importBankTransactions(ctx, input), getTranslations("transactions")]);
  if (!result.ok) return { error: messageOf(result, t, "import.errors.invalid") };
  return { result: result.data };
}

export async function dismissBankAction(keys: string[]): Promise<{ dismissed?: number; error?: string }> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([dismissBankTransactions(ctx, keys), getTranslations("bank")]);
  return result.ok ? { dismissed: result.data.dismissed } : { error: messageOf(result, t, "errors.invalid") };
}
