// The signed-in user's unread notification count, for the badge in the navigation.
// The navigation stays mounted between pages, so it asks again after each navigation and now and then.
import { getHouseholdContext, getSession } from "@/lib/dal";
import { unreadNotificationCount } from "@/lib/services/notifications";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ unread: 0 }, { status: 401 });
  const ctx = await getHouseholdContext();
  const unread = ctx ? await unreadNotificationCount(ctx) : 0;
  return Response.json({ unread }, { headers: { "Cache-Control": "no-store" } });
}
