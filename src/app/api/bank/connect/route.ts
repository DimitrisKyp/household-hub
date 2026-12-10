// Starts connecting a bank (services/bank.ts): /api/bank/connect?bank=<name> sends the person to the
// bank's login page. A link rather than a form, because the Content-Security-Policy only lets forms
// go to this site ("form-action 'self'"), and browsers apply that to the redirect too.
//
// A random `state` goes to the bank and, in a short-lived cookie, stays with this browser; the
// callback accepts the bank's answer only when the two match. So nobody can send someone a link that
// attaches their own bank account to that person's household.
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getLocale } from "@/i18n/server";
import { requireHousehold } from "@/lib/dal";
import { BANK_STATE_COOKIE, bankStateCookie } from "@/lib/bank-cookie";
import { startBankConnection } from "@/lib/services/bank";
import { SITE_URL } from "@/lib/site";

export async function GET(request: Request) {
  const ctx = await requireHousehold();
  const bank = new URL(request.url).searchParams.get("bank") ?? "";
  const state = randomBytes(32).toString("base64url");
  let result;
  try {
    result = await startBankConnection(ctx, bank, { state, language: await getLocale() });
  } catch (error) {
    console.error("Bank connection could not start", error);
    return NextResponse.redirect(`${SITE_URL}/budget?problem=startFailed`, 303);
  }
  if (!result.ok) return NextResponse.redirect(`${SITE_URL}/budget?problem=startFailed`, 303);
  const response = NextResponse.redirect(result.data.url, 303);
  response.cookies.set(BANK_STATE_COOKIE, bankStateCookie(state, ctx.householdId), {
    httpOnly: true,
    secure: SITE_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/api/bank",
    maxAge: 15 * 60,
  });
  return response;
}
