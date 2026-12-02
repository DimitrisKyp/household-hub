// What the user is waiting for right now: a page loading, a form being saved. The progress bar at the
// top of the screen (components/ProgressBar.tsx) shows while anything is. A tiny store outside React:
// a count and the listeners to tell when it changes, read with useSyncExternalStore.
// Client-side only state; on the server nothing is ever pending.

let pendingCount = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

/**
 * Something started. Returns the function that marks it finished; calling that more than once
 * does nothing, so a cleanup that runs twice can't push the count below what's really running.
 */
export function startPending(): () => void {
  pendingCount += 1;
  notify();
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    pendingCount -= 1;
    notify();
  };
}

export function subscribePending(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isAnythingPending = () => pendingCount > 0;

// ── Navigation ───────────────────────────────────────────────────────────────
// A page change is pending from the click until the address changes. Only one at a time: a second
// click replaces the first (the router drops the first one too). Pages with a loading skeleton
// (app/(app)/loading.tsx) change the address at once and keep the bar on themselves until the page
// is there: the skeleton renders a PendingSignal.

/** Most pages load within this; past it the bar stops, so a navigation that never lands can't leave it running. */
const NAVIGATION_TIMEOUT_MS = 15_000;

let finishNavigation: (() => void) | null = null;
let navigationTimer: ReturnType<typeof setTimeout> | undefined;

/** A navigation to another address started (a link click, or router.push). */
export function startNavigation() {
  endNavigation();
  finishNavigation = startPending();
  navigationTimer = setTimeout(endNavigation, NAVIGATION_TIMEOUT_MS);
}

/** The address changed (or the navigation was abandoned). */
export function endNavigation() {
  clearTimeout(navigationTimer);
  finishNavigation?.();
  finishNavigation = null;
}
