"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

export const TOOLBAR_ACTION =
  "inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[12.5px] text-ink hover:bg-paper-2";

/** A small toolbar above a point of the document. Scrolling or resizing closes it. */
export function ReaderFloatingToolbar({
  x,
  y,
  label,
  onClose,
  children,
}: {
  x: number;
  y: number;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const toolbarRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const { offsetWidth: width, offsetHeight: height } = toolbar;
    const left = Math.max(8, Math.min(x - width / 2, window.innerWidth - width - 8));
    const preferredTop = y - height >= 8 ? y - height : y + 16;
    const top = Math.max(8, Math.min(preferredTop, window.innerHeight - height - 8));
    toolbar.style.left = `${left}px`;
    toolbar.style.top = `${top}px`;
  }, [x, y]);

  useEffect(() => {
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={toolbarRef}
      className="fixed z-30 max-w-[calc(100vw-16px)] rounded-lg border border-rule bg-paper p-1 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.35)]"
      onMouseDown={(event) => event.preventDefault()}
      role="toolbar"
      aria-label={label}
    >
      <div className="flex flex-wrap items-center gap-0.5">{children}</div>
    </div>
  );
}
