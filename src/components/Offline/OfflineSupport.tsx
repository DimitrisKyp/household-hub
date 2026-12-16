"use client";

// Offline, the signed-in pages are view only. This starts the service worker that saves them
// (public/sw.js), shows the "You're offline" bar, stops everything that needs the server, and goes
// back to the live page once the server answers again.
import { useEffect, useState } from "react";
import { useOffline } from "@/hooks/useOffline";
import { useLocale, useTranslations } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { savedAt } from "@/lib/offline";

const CHECK_EVERY_MS = 5_000;
// Shorter than the service worker's limit for a page: after a check that passes, the reload does too.
const CHECK_TIMEOUT_MS = 5_000;

// Every form, and the controls that change or load something without one (data-needs-connection).
// Greyed out in globals.css.
const NEEDS_CONNECTION = 'button[type="submit"], [data-needs-connection]';

/** Saves the pages when the app opens, and when it comes back to the front. */
function useSavedPages() {
  useEffect(() => {
    // Not in development: saved scripts would get in the way of hot reloading.
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return undefined;
    const save = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const registration = await navigator.serviceWorker.ready;
      registration.active?.postMessage("save");
    };
    // It fails in some private windows: the app then simply doesn't work offline.
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then(save)
      .catch(() => {});
    document.addEventListener("visibilitychange", save);
    return () => document.removeEventListener("visibilitychange", save);
  }, []);
}

/** On a saved copy: loads the live page as soon as the server answers. */
function useReturnToLivePage(offline: boolean) {
  useEffect(() => {
    if (!offline || !savedAt()) return undefined;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const response = await fetch(window.location.href, { cache: "no-store", signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
        // The header tells the app from a Wi-Fi network's own sign-in page (next.config.mts).
        if (response.ok && response.headers.has("x-household-app")) window.location.reload();
      } catch {
        // Still offline.
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [offline]);
}

export default function OfflineSupport() {
  const offline = useOffline();
  const t = useTranslations("common");
  const locale = useLocale();
  // They tried to change something: the bar says why nothing happened.
  const [blocked, setBlocked] = useState(false);
  useSavedPages();
  useReturnToLivePage(offline);

  useEffect(() => {
    if (!offline) return undefined;
    document.documentElement.toggleAttribute("data-offline", true);
    const stop = (event: Event) => {
      if (event.type === "click" && !(event.target instanceof Element && event.target.closest(NEEDS_CONNECTION))) return;
      event.preventDefault();
      event.stopPropagation();
      setBlocked(true);
    };
    // On window, in the capture phase: before React, whose own listeners are on the document.
    window.addEventListener("click", stop, { capture: true });
    window.addEventListener("submit", stop, { capture: true });
    return () => {
      document.documentElement.toggleAttribute("data-offline", false);
      window.removeEventListener("click", stop, { capture: true });
      window.removeEventListener("submit", stop, { capture: true });
      setBlocked(false);
    };
  }, [offline]);

  const saved = offline ? savedAt() : null;
  const time = saved
    ? new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: "medium", timeStyle: "short" }).format(new Date(saved))
    : null;
  // The status element is always there: screen readers announce text that appears inside it.
  return (
    <div role="status" data-offline-bar className="shrink-0">
      {offline ? (
        <p className="border-b border-amber-400/30 bg-amber-400/10 px-4 py-2 text-center text-sm text-amber-200">
          <strong className="font-semibold">{t("offline.title")}</strong>{" "}
          {blocked ? t("offline.blocked") : time ? t("offline.savedAt", { time }) : t("offline.viewOnly")}
        </p>
      ) : null}
    </div>
  );
}
