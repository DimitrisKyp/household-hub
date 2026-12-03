// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { getUnread, refreshUnread, resetUnreadStore, setUnread, subscribeUnread } from "@/lib/unread-store";

afterEach(() => {
  vi.unstubAllGlobals();
  resetUnreadStore();
});

/** A fetch whose answers arrive only when the test says so. */
function controlledFetch() {
  const pending: ((unread: number) => void)[] = [];
  const fetchMock = vi.fn(
    () =>
      new Promise(resolve => {
        pending.push(unread => resolve({ ok: true, json: async () => ({ unread }) }));
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, answer: (unread: number) => pending.shift()?.(unread) };
}

describe("unread store", () => {
  it("tells subscribers only when the count really changes", () => {
    const listener = vi.fn();
    subscribeUnread(listener);
    setUnread(2);
    setUnread(2);
    setUnread(3);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getUnread()).toBe(3);
  });

  it("asks once at a time, and once more if asked meanwhile, however often", async () => {
    const { fetchMock, answer } = controlledFetch();
    const first = refreshUnread();
    void refreshUnread();
    void refreshUnread();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answer(1);
    // The first answer may be older than what was asked meanwhile: one more request.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    answer(2);
    await first;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getUnread()).toBe(2);
  });

  it("doesn't ask while the tab is hidden", async () => {
    const { fetchMock } = controlledFetch();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await refreshUnread();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
