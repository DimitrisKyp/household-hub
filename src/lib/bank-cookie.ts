// The cookie that ties a bank's answer to the browser that went to the bank (api/bank/connect and
// api/bank/callback): the random state, and the household it was started for.
import { timingSafeEqual } from "node:crypto";

export const BANK_STATE_COOKIE = "bank_auth_state";

export const bankStateCookie = (state: string, householdId: string) => `${state}.${householdId}`;

/** Whether the bank's `state` is the one this browser was sent with, for this household. */
export function stateMatches(cookie: string | undefined, state: string | null, householdId: string) {
  if (!cookie || !state) return false;
  const expected = Buffer.from(bankStateCookie(state, householdId));
  const given = Buffer.from(cookie);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
