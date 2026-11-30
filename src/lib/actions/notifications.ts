"use server";

// Server Actions for the notifications pop-up. Everyone in a household (viewers too) can read
// and dismiss their own notifications, and only their own ("notification.read" in lib/policy.ts).
import { requireHousehold } from "@/lib/dal";
import { field } from "@/lib/forms";
import { markAllNotificationsRead, markNotificationRead } from "@/lib/services/notifications";

// Links are written by the app, but only ever follow ones inside it.
const isInternalLink = (link: unknown): link is string => typeof link === "string" && link.startsWith("/") && !link.startsWith("//");

/** Marks a notification read. Returns { link }: where it's about, or null when it isn't about a page. */
export async function openNotificationAction(formData: FormData): Promise<{ link: string | null }> {
  const ctx = await requireHousehold();
  const found = await markNotificationRead(ctx, field(formData, "notificationId"));
  return { link: found && isInternalLink(found.link) ? found.link : null };
}

export async function markAllNotificationsReadAction() {
  await markAllNotificationsRead(await requireHousehold());
}
