import { afterEach, describe, expect, it, vi } from "vitest";
import { endNavigation, isAnythingPending, startNavigation, startPending, subscribePending } from "@/lib/pending";

// The store is shared by the whole module, like in the app: every test leaves nothing running.
afterEach(() => {
  endNavigation();
  vi.useRealTimers();
});

describe("startPending", () => {
  it("is pending until everything that started has finished", () => {
    const first = startPending();
    const second = startPending();
    first();
    expect(isAnythingPending()).toBe(true);
    second();
    expect(isAnythingPending()).toBe(false);
  });

  it("counts a finish only once, so a cleanup that runs twice can't hide other work", () => {
    const other = startPending();
    const done = startPending();
    done();
    done();
    expect(isAnythingPending()).toBe(true);
    other();
    expect(isAnythingPending()).toBe(false);
  });

  it("tells the subscribers on every change", () => {
    const listener = vi.fn();
    const unsubscribe = subscribePending(listener);
    const done = startPending();
    done();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    startPending()();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("navigation", () => {
  it("is pending from the click until the address changes", () => {
    startNavigation();
    expect(isAnythingPending()).toBe(true);
    endNavigation();
    expect(isAnythingPending()).toBe(false);
  });

  it("keeps one navigation at a time: a second click replaces the first", () => {
    startNavigation();
    startNavigation();
    endNavigation();
    expect(isAnythingPending()).toBe(false);
  });

  it("gives up after a while, so a navigation that never lands can't leave the bar on", () => {
    vi.useFakeTimers();
    startNavigation();
    vi.advanceTimersByTime(14_999);
    expect(isAnythingPending()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isAnythingPending()).toBe(false);
  });
});
