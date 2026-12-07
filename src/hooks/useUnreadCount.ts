import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { getUnread, refreshUnread, subscribeUnread } from "@/lib/unread-store";

/**
 * The unread notification count (lib/unread-store.ts). Until the first answer arrives it's the
 * server's count from the page (`initial`); it's asked again after each navigation (the layout,
 * and so `initial`, stays the same between pages), when the window regains focus, and when live
 * updates or the menu say something changed (they call refreshUnread).
 */
export function useUnreadCount(initial: number): number {
  const pathname = usePathname();
  const unread = useSyncExternalStore(
    subscribeUnread,
    () => getUnread() ?? initial,
    () => initial,
  );

  useEffect(() => {
    void refreshUnread();
  }, [pathname]);

  useEffect(() => {
    const onFocus = () => void refreshUnread();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  return unread;
}
