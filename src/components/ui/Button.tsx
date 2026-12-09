import type { ComponentPropsWithoutRef, ReactNode } from "react";
import PendingSignal from "@/components/ui/PendingSignal";

// Buttons in the app's variants. buttonClasses() styles a <Link> or <a> the same way.
const VARIANTS = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover",
  success: "bg-emerald-500 text-slate-950 hover:bg-emerald-400",
  // Filled like success, in a softer rose than plain red (globals.css, --danger per theme).
  danger: "bg-danger text-on-danger hover:bg-danger-hover",
  secondary: "border border-line text-slate-200 hover:border-cyan-400/40 hover:text-white",
};
const SIZES = {
  md: "rounded-control px-4 py-3",
  sm: "rounded-control px-4 py-2.5 text-sm",
  xs: "rounded-lg px-2.5 py-1.5 text-xs",
  /** Beside a small text field (same height): e.g. a goal's Add money. */
  compact: "rounded-lg px-3 py-1.5 text-sm",
  pill: "rounded-full px-4 py-2 text-sm",
};

export type ButtonVariant = keyof typeof VARIANTS;
export type ButtonSize = keyof typeof SIZES;

/** The styling options shared by Button, SubmitButton and buttonClasses(). */
export type ButtonStyle = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  /** Busy: a sheen runs across it (globals.css, .is-pending), at full strength rather than greyed out. */
  pending?: boolean;
  className?: string;
};

export function buttonClasses({ variant = "primary", size = "md", block = false, pending = false, className = "" }: ButtonStyle = {}) {
  return [
    "inline-flex items-center justify-center text-center font-medium transition",
    pending ? "is-pending cursor-wait" : "disabled:cursor-not-allowed disabled:opacity-60",
    VARIANTS[variant],
    SIZES[size],
    block ? "w-full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Every native <button> prop (onClick, disabled, aria-*, …) plus the style options. */
export type ButtonProps = ComponentPropsWithoutRef<"button"> & ButtonStyle;

/**
 * A button in the app's style. With `pending` it's busy: it can't be clicked again (no double
 * saves), says so to screen readers (aria-busy), keeps its label under a moving sheen, and shows the
 * progress bar at the top of the screen.
 */
export default function Button({
  variant,
  size,
  block,
  pending = false,
  className,
  type = "button",
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={buttonClasses({ variant, size, block, pending, className })}
      {...props}
    >
      {children}
      {pending ? <PendingSignal /> : null}
    </button>
  );
}

type SubmitButtonProps = ButtonStyle & {
  pending: boolean;
  pendingText: ReactNode;
  children: ReactNode;
};

/** A form's main button: busy, with a "…ing" label, while the form is being sent. */
export function SubmitButton({ pending, pendingText, children, variant, size, block = true, className }: SubmitButtonProps) {
  return (
    <Button type="submit" pending={pending} variant={variant} size={size} block={block} className={className}>
      {pending ? pendingText : children}
    </Button>
  );
}
