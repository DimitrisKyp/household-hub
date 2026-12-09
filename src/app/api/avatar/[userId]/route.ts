// A profile photo uploaded on the Account page (services/avatars.ts), for its owner and the people
// in their household. The address carries the photo's version (?v=…), so browsers keep it for good.
import { getSession } from "@/lib/dal";
import { avatarFor } from "@/lib/services/avatars";

export async function GET(_request: Request, ctx: RouteContext<"/api/avatar/[userId]">) {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });
  const { userId } = await ctx.params;
  const avatar = await avatarFor(session.user.id, userId);
  // The same answer for "no photo" and "not yours to see", so nobody learns who has one.
  if (!avatar) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(avatar.data), {
    headers: {
      "Content-Type": avatar.contentType,
      // Only this browser (it depends on who's signed in), and for good: a new photo has a new address.
      "Cache-Control": "private, max-age=31536000, immutable",
      // An image only: even if a browser tried to treat it as a page, nothing in it could run.
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
