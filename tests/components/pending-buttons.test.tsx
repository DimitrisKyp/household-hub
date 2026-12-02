// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Button from "@/components/ui/Button";
import { isAnythingPending } from "@/lib/pending";

// Each test unmounts its button: unmounting is what ends a busy button's signal.
describe("Button pending", () => {
  it("is busy: can't be clicked again, says so, keeps its label and shows the progress bar", () => {
    const { unmount } = render(<Button pending>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveClass("is-pending");
    expect(isAnythingPending()).toBe(true);

    unmount();
    expect(isAnythingPending()).toBe(false);
  });

  it("stops the progress bar as soon as it's no longer pending", () => {
    const { rerender, unmount } = render(<Button pending>Save</Button>);
    rerender(<Button pending={false}>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button).not.toHaveClass("is-pending");
    expect(isAnythingPending()).toBe(false);
    unmount();
  });

  it("stays disabled when it's disabled for another reason", () => {
    const { unmount } = render(<Button disabled>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(isAnythingPending()).toBe(false);
    unmount();
  });
});
