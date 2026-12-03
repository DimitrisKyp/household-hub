// The Excel report: GET /api/export?period=thisMonth|lastMonth|thisYear|lastYear|all|custom[&from=&to=]
// Opened by the plain form on the Insights page, so the browser downloads the file by itself.
// Problems a person can fix (bad dates, a period too big) send them back to the form with
// ?exportError=<key>, since a JSON error would replace the page.
//
// A GET that only reads: a site elsewhere can make the browser request it (the cookie is sent on
// a top-level navigation), but can't read the file it gets back, so it needs no CSRF token.
import type { NextRequest } from "next/server";
import { getLocale } from "@/i18n/server";
import { getSession, householdContextFor } from "@/lib/dal";
import { exportFileName, resolveExportPeriod } from "@/lib/export-period";
import { buildExportWorkbook } from "@/lib/export-workbook";
import { todayIn } from "@/lib/format";
import { can } from "@/lib/policy";
import { loadExportData } from "@/lib/services/export";
import { logEvent } from "@/lib/telemetry";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.redirect(new URL("/sign-in", request.url), 303);
  const ctx = await householdContextFor(session.user);
  if (!ctx) return Response.redirect(new URL("/onboarding", request.url), 303);
  // The service checks this too (authorize); checking first gives a clear 403 instead of an error.
  if (!can(ctx.subject, "household.export")) return new Response("Forbidden", { status: 403 });

  const params = request.nextUrl.searchParams;
  const input = { period: params.get("period"), from: params.get("from"), to: params.get("to") };
  /** Back to the form with what was chosen, and the message to show. */
  const backWith = (error: string) => {
    const back = new URL("/insights", request.url);
    const range = params.get("range");
    if (range) back.searchParams.set("range", range);
    for (const [key, value] of Object.entries(input)) if (value) back.searchParams.set(key, value);
    back.searchParams.set("exportError", error);
    back.hash = "export";
    return Response.redirect(back, 303);
  };

  const today = todayIn(ctx.timezone);
  const period = resolveExportPeriod(input, today);
  if (!period.ok) return backWith(period.error);

  const loaded = await loadExportData(ctx, period.value.range);
  if (!loaded.ok) return backWith(loaded.code === "conflict" ? loaded.message.key : "errors.invalidDate");
  const { data } = loaded;

  const workbook = buildExportWorkbook({
    data,
    period: period.value,
    household: { name: ctx.householdName, currency: ctx.currency },
    locale: await getLocale(),
    generatedAt: new Date(),
    today,
  });
  const file = await workbook.xlsx.writeBuffer();

  // That an export happened, its period and size; no user or household ids (see telemetry.ts).
  logEvent("data_export", { period: period.value.period, expenses: data.expenses.length, bytes: file.byteLength });

  return new Response(file, {
    headers: {
      "Content-Type": XLSX,
      "Content-Disposition": `attachment; filename="${exportFileName(period.value, today)}"`,
      // Personal data: never kept by the browser cache or a proxy.
      "Cache-Control": "private, no-store",
    },
  });
}
