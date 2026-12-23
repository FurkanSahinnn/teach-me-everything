"use client";

import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useLocalePick } from "@/i18n/IntlProvider";
import { cn } from "@/lib/utils/cn";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "full";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
  hideClose?: boolean;
  ariaLabel?: string;
  closeLabel?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  bodyClassName?: string;
};

const SIZE: Record<ModalSize, string> = {
  sm: "max-w-[380px]",
  md: "max-w-[480px]",
  lg: "max-w-[640px]",
  xl: "max-w-[820px]",
  full: "max-w-[min(100%-1rem,1100px)]",
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

// Open dialogs, oldest first: keys belong to the last one only.
const openStack: string[] = [];

const FIELD_SELECTOR = "input:not([type='hidden']):not([disabled]),textarea:not([disabled]),select:not([disabled])";

function activeElement(): Element | null {
  return typeof document === "undefined" ? null : document.activeElement;
}

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute("aria-hidden") &&
      el.offsetParent !== null,
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  closeOnBackdrop = true,
  closeOnEsc = true,
  hideClose = false,
  ariaLabel,
  closeLabel,
  initialFocusRef,
  className,
  bodyClassName,
}: ModalProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pick = useLocalePick();
  // Read during render: by the time effects run, an `autoFocus` field inside
  // the dialog has already taken focus from whatever opened it.
  const [opener, setOpener] = useState<{ open: boolean; element: Element | null }>(() => ({
    open,
    element: open ? activeElement() : null,
  }));
  if (opener.open !== open) setOpener({ open, element: open ? activeElement() : opener.element });
  const openerRef = useRef<Element | null>(null);
  useEffect(() => {
    openerRef.current = opener.element;
  }, [opener]);
  const [entered, setEntered] = useState(false);

  // Callers commonly pass inline arrow functions for onClose, which produces
  // a new reference on every parent render. Keeping these in the useEffect
  // deps would tear down + re-arm the entire focus/keyboard/scroll-lock
  // setup on every keystroke inside the modal, causing focus to jump to the
  // first focusable element (the close X) and blocking input typing.
  // Stabilise via refs so the effect only re-runs when `open` actually changes.
  const onCloseRef = useRef(onClose);
  const closeOnEscRef = useRef(closeOnEsc);
  const initialFocusRefRef = useRef(initialFocusRef);
  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscRef.current = closeOnEsc;
    initialFocusRefRef.current = initialFocusRef;
  }, [onClose, closeOnEsc, initialFocusRef]);

  useEffect(() => {
    if (!open) {
      queueMicrotask(() => setEntered(false));
      return;
    }

    openStack.push(titleId);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const enterFrame = requestAnimationFrame(() => setEntered(true));

    function onKey(event: KeyboardEvent): void {
      if (openStack[openStack.length - 1] !== titleId) return;
      if (event.key === "Escape" && closeOnEscRef.current) {
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab") {
        const root = dialogRef.current;
        if (!root) return;
        const focusables = getFocusable(root);
        if (focusables.length === 0) {
          event.preventDefault();
          root.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey && (active === first || !root.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (active === last || !root.contains(active))
        ) {
          // Mirror the shift-branch guard: also pull focus back to `first`
          // when it has escaped the dialog entirely, not only when it sits on
          // the last focusable.
          event.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", onKey);

    const focusFrame = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      const explicit = initialFocusRefRef.current?.current;
      // Focus already inside means a child claimed it (`autoFocus`).
      if (!explicit && dialog?.contains(document.activeElement)) return;
      const target =
        explicit ??
        bodyRef.current?.querySelector<HTMLElement>(FIELD_SELECTOR) ??
        (dialog ? getFocusable(dialog)[0] ?? dialog : null);
      target?.focus();
    });

    return () => {
      window.removeEventListener("keydown", onKey);
      cancelAnimationFrame(enterFrame);
      cancelAnimationFrame(focusFrame);
      document.body.style.overflow = prevOverflow;
      openStack.splice(openStack.lastIndexOf(titleId), 1);
      const last = openerRef.current;
      if (last instanceof HTMLElement) last.focus();
    };
  }, [open, titleId]);

  if (!open) return null;

  function onBackdropMouseDown(event: MouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget && closeOnBackdrop) onClose();
  }

  const node = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="presentation"
      onMouseDown={onBackdropMouseDown}
    >
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 bg-black/45 backdrop-blur-[3px]",
          "transition-opacity duration-[160ms] ease-[cubic-bezier(0.2,0.6,0.2,1)]",
          entered ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        aria-label={!title && ariaLabel ? ariaLabel : undefined}
        tabIndex={-1}
        className={cn(
          "relative flex w-full max-h-[calc(100dvh-2rem)] flex-col",
          "rounded-[var(--radius-lg)] border border-rule bg-paper shadow-[var(--shadow-deep)]",
          "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper",
          "transition-[opacity,transform] duration-[180ms] ease-[cubic-bezier(0.2,0.6,0.2,1)]",
          entered ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2",
          SIZE[size],
          className,
        )}
      >
        {(title || !hideClose) && (
          <div className="flex items-start justify-between gap-3 border-b border-rule-soft px-5 pt-4 pb-3">
            <div className="min-w-0 flex-1">
              {title && (
                <h2
                  id={titleId}
                  className="font-serif text-[22px] leading-tight tracking-tight text-ink"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p id={descId} className="mt-1 text-[13px] text-ink-3">
                  {description}
                </p>
              )}
            </div>
            {!hideClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel ?? pick("Kapat", "Close")}
                className={cn(
                  "-m-1 grid h-8 w-8 place-items-center rounded-[8px] text-ink-3",
                  "transition-[background,color] duration-[120ms]",
                  "hover:bg-paper-2 hover:text-ink",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                )}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        )}
        <div
          ref={bodyRef}
          className={cn(
            "flex-1 overflow-auto px-5 py-4 text-[14px] text-ink",
            bodyClassName,
          )}
        >
          {children}
        </div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rule bg-paper-2 px-4 py-3 rounded-b-[var(--radius-lg)]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(node, document.body);
}
