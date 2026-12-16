import { useSyncExternalStore } from "react";
import { isOffline, subscribeOffline } from "@/lib/offline";

/** True while offline (see lib/offline.ts). False on the server and until the page is interactive. */
export const useOffline = () => useSyncExternalStore(subscribeOffline, isOffline, () => false);
