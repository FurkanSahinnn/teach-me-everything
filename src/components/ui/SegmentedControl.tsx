"use client";

import { type ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export type SegmentOption<T extends string> = {
  value: T;
  label: ReactNode;
};

type Size = "sm" | "md";
type Tone = "default" | "inverted";

type Props<T extends string> = {
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  size?: Size;
  tone?: Tone;
  className?: string;
  ariaLabel?: string;
  mono?: boolean;
  /** When true, all segments are non-interactive (e.g. while a job runs). */
  disabled?: boolean;
};

const SIZE_BUTTON: Record<Size, string> = {
  sm: "min-h-8 px-2.5 py-1 text-xs",
  md: "min-h-9 px-3 py-1.5 text-[length:var(--type-sm)]",
};

const TONE_CONTAINER = {
  default: "border-rule bg-paper-3",
  inverted: "border-ink-2 bg-ink",
};

const TONE_ACTIVE = {
  default: "bg-paper text-ink shadow-[var(--shadow-soft)] ring-1 ring-rule font-semibold",
  inverted: "bg-paper text-ink font-semibold",
};

const TONE_INACTIVE = {
  default: "text-ink-3 hover:text-ink hover:bg-paper-2",
  inverted: "text-paper/75 hover:text-paper",
};

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  size = "md",
  tone = "default",
  className,
  ariaLabel,
  mono = false,
  disabled = false,
}: Props<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      className={cn(
        "inline-flex max-w-full flex-wrap items-stretch gap-1 rounded-sm border p-1",
        TONE_CONTAINER[tone],
        disabled && "opacity-60",
        className,
      )}
    >
      {options.map((option, index) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active || (index === 0 && !options.some((o) => o.value === value)) ? 0 : -1}
            onKeyDown={(event) => {
              const next = event.key === "Home" ? 0
                : event.key === "End" ? options.length - 1
                : ["ArrowRight", "ArrowDown"].includes(event.key) ? (index + 1) % options.length
                : ["ArrowLeft", "ArrowUp"].includes(event.key) ? (index + options.length - 1) % options.length
                : null;
              if (next === null) return;
              event.preventDefault();
              const target = event.currentTarget.parentElement?.children[next];
              if (target instanceof HTMLButtonElement) {
                target.focus();
                target.click();
              }
            }}
            disabled={disabled}
            onClick={() => {
              if (!disabled) onChange(option.value);
            }}
            className={cn(
              "inline-flex flex-auto items-center justify-center rounded-xs font-medium",
              "transition-colors duration-150",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-paper-3",
              disabled
                ? "cursor-not-allowed"
                : "active:scale-[0.97]",
              SIZE_BUTTON[size],
              mono && "font-mono",
              active ? TONE_ACTIVE[tone] : TONE_INACTIVE[tone],
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
