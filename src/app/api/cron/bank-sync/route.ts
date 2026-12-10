// The daily bank sync (lib/services/bank.ts, runBankSync): balances and new transactions of every
// connected account. Called like the reminders job (api/cron/reminders), with CRON_SECRET.
import { timingSafeEqual } from "node:crypto";
import { runBankSync } from "@/lib/services/bank";

// Each account is two requests to its bank, one household after another.
export const maxDuration = 60;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const result = await runBankSync();
  console.log(JSON.stringify({ event: "bank_sync", ...result }));
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
