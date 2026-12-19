"use client";

import { cn } from "@/lib/utils/cn";

type Size = "sm" | "md";

type Props = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  size?: Size;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
};

export function Switch({
  checked,
  onCheckedChange,
  size = "md",
  disabled,
  ariaLabel,
  id,
}: Props) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onCheckedChange(!checked)}
      className={cn(
        "relative shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper",
        "disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-6 w-10" : "h-7 w-12",
        checked ? "bg-action" : "bg-ink-4 hover:bg-ink-3",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute left-1 top-1 rounded-full shadow-[var(--shadow-soft)] transition-transform duration-150",
          size === "sm" ? "size-4" : "size-5",
          checked ? "bg-on-action" : "bg-paper",
          checked && (size === "sm" ? "translate-x-4" : "translate-x-5"),
        )}
      />
    </button>
  );
}
