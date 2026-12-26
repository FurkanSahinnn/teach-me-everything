"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ReaderFloatingToolbar, TOOLBAR_ACTION } from "@/components/notebook/ReaderFloatingToolbar";
import { useToast } from "@/components/ui/Toast";
import { deleteHighlight } from "@/lib/db/highlights";

/** The highlight drawn at a point of the window; the newest one if several overlap. */
function highlightAt(page: Element, x: number, y: number): string | undefined {
  const hits = [...page.querySelectorAll<HTMLElement>("[data-pdf-highlight]")].filter((highlight) =>
    [...highlight.children].some((part) => {
      const rect = part.getBoundingClientRect();
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }),
  );
  return hits.at(-1)?.dataset.pdfHighlight;
}

/** Clicking a highlight on the PDF offers to remove it. */
export function PdfHighlightMenu({
  scrollRoot,
  pick,
}: {
  scrollRoot: HTMLElement | null;
  pick: (tr: string, en: string) => string;
}) {
  const { toast } = useToast();
  const [target, setTarget] = useState<{ id: string; x: number; y: number } | null>(null);
  const close = useCallback(() => setTarget(null), []);

  useEffect(() => {
    if (!scrollRoot) return;
    // The text layer covers the highlights, so the click is matched by position.
    function onClick(event: MouseEvent) {
      const page = event.target instanceof Element ? event.target.closest("[data-page-number]") : null;
      const selection = window.getSelection();
      if (!page || (selection && !selection.isCollapsed)) return;
      const id = highlightAt(page, event.clientX, event.clientY);
      setTarget(id ? { id, x: event.clientX, y: event.clientY - 8 } : null);
    }
    scrollRoot.addEventListener("click", onClick);
    return () => scrollRoot.removeEventListener("click", onClick);
  }, [scrollRoot]);

  useEffect(() => {
    if (!target) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    function onMouseDown(event: MouseEvent) {
      if (event.target instanceof Element && event.target.closest('[role="toolbar"]')) return; // the menu itself
      close();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [target, close]);

  if (!target) return null;
  // Outside the reader's `@container`, which some WebViews make the containing block of `fixed`.
  return createPortal(
    <ReaderFloatingToolbar x={target.x} y={target.y} label={pick("Vurgu işlemleri", "Highlight actions")} onClose={close}>
      <button
        type="button"
        className={TOOLBAR_ACTION}
        onClick={() => {
          close();
          void deleteHighlight(target.id).catch(() =>
            toast({ variant: "error", title: pick("Vurgu silinemedi", "Could not remove highlight") }),
          );
        }}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
        {pick("Vurguyu kaldır", "Remove highlight")}
      </button>
    </ReaderFloatingToolbar>,
    document.body,
  );
}
