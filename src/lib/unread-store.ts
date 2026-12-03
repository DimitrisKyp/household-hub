// The unread notification count: one copy for the whole tab, shared by the bell's badge, its menu and
// live updates (hooks/useUnreadCount.ts reads it). A tiny store outside React, like lib/pending.ts:
// the value and the listeners to tell when it changes, read with useSyncExternalStore.
// Client-side only; the server renders the count it passes in (the layout's prop) instead.

let unread: number | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

let inFlight: Promise<void> | null = null;
let again = false;

export function subscribeUnread(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The last known count, or null before the first one arrived. */
export const getUnread = () => unread;

export function setUnread(count: number) {
  if (count === unread) return;
  unread = count;
  notify();
}

/**
 * Asks the server for the count. One request at a time: asking while one is running asks once more
 * after it (a notification may have arrived after that request was answered), however often it's
 * asked meanwhile. A failed request keeps the last count. Skipped while the tab is hidden; the
 * window's focus asks again (see useUnreadCount).
 */
export function refreshUnread(): Promise<void> {
  if (inFlight) {
    again = true;
    return inFlight;
  }
  const ask = async (): Promise<void> => {
    again = false;
    if (document.visibilityState !== "visible") return;
    try {
      const response = await fetch("/api/notifications/unread", { cache: "no-store" });
      if (response.ok) setUnread(((await response.json()) as { unread: number }).unread);
    } catch {
      // Offline or the server is restarting: keep the last count.
    }
    if (again) return ask();
  };
  inFlight = ask().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** For tests: forget the count and any request. */
export function resetUnreadStore() {
  unread = null;
  inFlight = null;
  again = false;
  listeners.clear();
}
