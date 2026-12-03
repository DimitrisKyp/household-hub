// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDismiss } from "@/hooks/useDismiss";
import { useUnreadCount } from "@/hooks/useUnreadCount";
import { refreshUnread, resetUnreadStore } from "@/lib/unread-store";

// The address the hooks see (next/navigation needs the app's router otherwise).
const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

describe("useDismiss", () => {
  function Menu({ open, onDismiss }: { open: boolean; onDismiss: () => void }) {
    const ref = useRef<HTMLDivElement>(null);
    useDismiss(open, onDismiss, { containerRef: ref });
    return (
      <div>
        <div ref={ref}>inside</div>
        <p>outside</p>
      </div>
    );
  }

  it("closes on Escape and on a click outside, but not inside", () => {
    const onDismiss = vi.fn();
    render(<Menu open onDismiss={onDismiss} />);
    fireEvent.pointerDown(screen.getByText("inside"));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByText("outside"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it("does nothing while closed", () => {
    const onDismiss = vi.fn();
    render(<Menu open={false} onDismiss={onDismiss} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe("useUnreadCount", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetUnreadStore();
    pathname.current = "/";
  });
  const answer = (unread: number) => ({ ok: true, json: async () => ({ unread }) });

  it("starts from the server's count, then asks again after a navigation and when told", async () => {
    const fetchMock = vi.fn().mockResolvedValue(answer(2));
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender } = renderHook(() => useUnreadCount(2));
    expect(result.current).toBe(2);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    fetchMock.mockResolvedValue(answer(4));
    pathname.current = "/budget";
    rerender();
    await waitFor(() => expect(result.current).toBe(4));

    fetchMock.mockResolvedValue(answer(5));
    await act(() => refreshUnread());
    expect(result.current).toBe(5);
  });

  it("is one count for every component that shows it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer(7)));
    const shown = [1, 2, 3].map(() => renderHook(() => useUnreadCount(1)));
    await waitFor(() => expect(shown.every(({ result }) => result.current === 7)).toBe(true));
    // Mounted at once: the first request, plus one more for those asking meanwhile; not one each.
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it("keeps the last count when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { result } = renderHook(() => useUnreadCount(3));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(result.current).toBe(3);
  });
});
