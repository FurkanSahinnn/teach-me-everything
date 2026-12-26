import type { ComponentProps } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * A textarea as tall as its text, wrapped lines included. `min-h-*` and
 * `max-h-*` classes set the least height and where it starts to scroll.
 *
 * It lies over an invisible copy of the text that gives the height, so it
 * follows typing and resizing without measuring. `field-sizing: content` does
 * the same but is missing from older WebKitGTK, which the Linux app runs on.
 */
export function GrowingTextarea({
  value,
  placeholder,
  className,
  wrapperClassName,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "rows" | "cols"> & {
  value: string;
  /** Styles the text and its copy alike, so it must hold all font, padding and size classes. */
  className?: string;
  /** Places the field in its parent. */
  wrapperClassName?: string;
}) {
  return (
    <div className={cn("relative min-w-0", wrapperClassName)}>
      <div
        aria-hidden
        // As an attribute, the copy is not found by a text search. The space
        // gives a line break at the end of the text its own line.
        data-value={`${value || (placeholder ?? "")} `}
        className={cn(
          className,
          "pointer-events-none invisible overflow-hidden whitespace-pre-wrap wrap-break-word after:content-[attr(data-value)]",
        )}
      />
      <textarea
        {...props}
        value={value}
        placeholder={placeholder}
        className={cn(className, "absolute inset-0 size-full resize-none")}
      />
    </div>
  );
}
