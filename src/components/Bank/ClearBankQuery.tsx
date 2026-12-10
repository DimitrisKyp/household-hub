"use client";
// Takes ?problem=… / ?connected=… (from api/bank/callback) out of the address once the notice is on
// screen, so a refresh or a bookmark doesn't show it again. Next.js keeps its router in step with
// window.history.replaceState.
import { useEffect } from "react";

const KEYS = ["problem", "connected"];

export default function ClearBankQuery() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!KEYS.some(key => url.searchParams.has(key))) return;
    for (const key of KEYS) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);
  return null;
}
