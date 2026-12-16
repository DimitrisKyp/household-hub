"use client";

// On the sign-in pages: deletes the pages saved on this device for offline use (public/sw.js), so
// nobody can open them after signing out, and the next person to sign in never sees them.
import { useEffect } from "react";

export default function ForgetSavedPages() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .getRegistration()
      .then(registration => registration?.active?.postMessage("forget"))
      .catch(() => {});
  }, []);
  return null;
}
