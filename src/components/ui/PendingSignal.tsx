"use client";

// Renders nothing: while it's on screen, the progress bar at the top shows. Button renders it while
// it's pending, so every form button feeds the bar without code of its own.
import { useEffect } from "react";
import { startPending } from "@/lib/pending";

export default function PendingSignal() {
  // startPending() returns the function that ends it: exactly what an effect's cleanup should be.
  useEffect(() => startPending(), []);
  return null;
}
