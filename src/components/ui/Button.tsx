import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export type ButtonVariant =
  | "default"
  | "primary"
  | "accent"
  | "ghost"
  | "danger";

export type ButtonSize =
  | "sm"
  | "md"
  | "lg"
  | "icon-sm"
  | "icon-md"
  | "icon-lg";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

const FILLED = "border-transparent bg-action text-on-action hover:brightness-105 active:brightness-95";
const VARIANT: Record<ButtonVariant, string> = {
  default: "border-rule-strong bg-paper text-ink shadow-[var(--shadow-soft)] hover:bg-paper-3 active:bg-paper-4",
  primary: FILLED,
  accent: FILLED,
  ghost: "border-transparent bg-transparent text-ink-2 hover:bg-paper-3 hover:text-ink active:bg-paper-4",
  danger: "border-transparent bg-err text-paper hover:brightness-105 active:brightness-95",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3.5 py-1.5 text-[13px] gap-2 rounded-[10px]",
  md: "min-h-10 px-4 py-2 text-[14px] gap-2.5 rounded-[10px]",
  lg: "min-h-12 px-6 py-3 text-[15px] gap-3 rounded-[12px]",
  "icon-sm": "h-9 w-9 rounded-[10px]",
  "icon-md": "h-11 w-11 rounded-[10px]",
  "icon-lg": "h-14 w-14 rounded-[12px]",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      className,
      variant = "default",
      size = "md",
      loading = false,
      disabled,
      type = "button",
      children,
      ...rest
    },
    ref,
  ) {
    const isDisabled = disabled || loading;
    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={cn(
          "relative inline-flex items-center justify-center border font-semibold select-none",
          "transition-[background-color,color,border-color,filter] duration-150",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper",
          "disabled:pointer-events-none disabled:opacity-50",
          VARIANT[variant],
          SIZE[size],
          className,
        )}
        {...rest}
      >
        {loading ? (
          <span className="absolute inset-0 grid place-items-center" aria-hidden>
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
          </span>
        ) : null}
        <span
          className={cn(
            "inline-flex min-w-0 items-center justify-center gap-[inherit] [overflow-wrap:anywhere]",
            loading && "invisible",
          )}
        >
          {children}
        </span>
      </button>
    );
  },
);
