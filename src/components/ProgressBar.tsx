"use client";

// The thin bar across the top of the screen while the user waits: for a page to load after a click,
// or for a form to be saved (see lib/pending.ts). It fades in only after a moment (globals.css), so
// quick changes don't flash it. Hidden from screen readers: the busy buttons say they're busy
// (aria-busy) and Next.js announces the new page.
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { endNavigation, isAnythingPending, startNavigation, subscribePending } from "@/lib/pending";

/** Whether a click on this link starts an in-app page change (not a new tab, a download or another site). */
function isAppNavigation(event: MouseEvent): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement)) return false;
  if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return false;
  const next = new URL(anchor.href, window.location.href);
  // Same page (or only a #section on it): nothing to load.
  return next.origin === window.location.origin && (next.pathname !== window.location.pathname || next.search !== window.location.search);
}

export default function ProgressBar() {
  const active = useSyncExternalStore(subscribePending, isAnythingPending, () => false);
  const pathname = usePathname();
  const search = useSearchParams().toString();

  // A link click starts it. Capture phase: <Link> calls preventDefault() on clicks it handles itself,
  // so by the time the event bubbles up it looks cancelled.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (isAppNavigation(event)) startNavigation();
    };
    // Back and Forward: the new address arrives with the popstate, so any earlier one is over.
    document.addEventListener("click", onClick, { capture: true });
    window.addEventListener("popstate", endNavigation);
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      window.removeEventListener("popstate", endNavigation);
    };
  }, []);

  // The new address is on screen: that navigation is done.
  useEffect(() => endNavigation(), [pathname, search]);

  return <div aria-hidden="true" className="progress-bar" data-active={active} />;
}
