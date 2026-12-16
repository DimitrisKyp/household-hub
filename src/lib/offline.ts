// Whether the app is offline, for the bar that says so and for turning off what needs the server.
// Offline means either the device says it has no connection, or this page is a copy saved earlier:
// the service worker (public/sw.js) shows one when the server can't be reached, whatever the device
// says (Wi-Fi without internet), and marks it with <html data-saved-at="…">.

/** When this page was saved, if it's a saved copy (ISO date), else null. */
export const savedAt = () => document.documentElement.dataset.savedAt ?? null;

export const isOffline = () => !navigator.onLine || savedAt() !== null;

export function subscribeOffline(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}
