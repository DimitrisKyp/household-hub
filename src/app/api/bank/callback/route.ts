// Where the bank sends the person back after they log in and agree to share their accounts
// (registered as a redirect URL in the Enable Banking application). See api/bank/connect.
import { NextResponse, type NextRequest } from "next/server";
import { BANK_STATE_COOKIE, stateMatches } from "@/lib/bank-cookie";
import { requireHousehold } from "@/lib/dal";
import { psuHeaders } from "@/lib/enable-banking";
import { clientIp } from "@/lib/request";
import { finishBankConnection } from "@/lib/services/bank";
import { SITE_URL } from "@/lib/site";

// The first sync of every account runs before the person is sent on.
export const maxDuration = 60;

const back = (query: string) => {
  const response = NextResponse.redirect(`${SITE_URL}/budget?${query}`, 303);
  response.cookies.delete({ name: BANK_STATE_COOKIE, path: "/api/bank" });
  return response;
};

export async function GET(request: NextRequest) {
  const ctx = await requireHousehold();
  const params = request.nextUrl.searchParams;
  if (!stateMatches(request.cookies.get(BANK_STATE_COOKIE)?.value, params.get("state"), ctx.householdId)) {
    return back("problem=stateMismatch");
  }
  // The person cancelled at the bank, or didn't agree to share.
  if (params.get("error") || !params.get("code")) return back("problem=cancelled");
  try {
    const psu = psuHeaders(await clientIp(), request.headers.get("user-agent"));
    const result = await finishBankConnection(ctx, params.get("code")!, psu);
    if (!result.ok) return back("problem=noAccounts");
    return back(`connected=${result.data.accounts}`);
  } catch (error) {
    console.error("Bank connection could not be finished", error);
    return back("problem=finishFailed");
  }
}
