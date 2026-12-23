"use client";

import { Highlighter, NotebookPen, Sparkles, SquareStack } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FlashcardEditModal } from "@/components/flashcards/FlashcardEditModal";
import { addQuoteToDocumentNote } from "@/components/notebook/quote-to-note";
import { selectedChunkId } from "@/components/notebook/reader-highlights";
import { Kbd } from "@/components/ui/Kbd";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { createHighlight } from "@/lib/db/highlights";
import type { ChunkRecord } from "@/lib/db/types";
import { useSelection, type SelectionData } from "@/stores/selection";

// Renders nothing until selection state changes. Lives in its own subscriber
// so the reader page does NOT re-render on selection — only this host (and the
// toolbar beneath it) re-renders, leaving ReaderPanel / MarkdownPreview
// untouched. That keeps the popover instant even on long sources.
export function ReaderSelectionToolbar({
  workspaceId,
  sourceId,
  sourceTitle,
  chunks,
  onAsk,
}: {
  workspaceId: string;
  sourceId: string;
  sourceTitle: string;
  chunks: ChunkRecord[];
  onAsk: (text: string) => void;
}) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const selection = useSelection((s) => s.selection);
  const setSelection = useSelection((s) => s.setSelection);
  const [cardAnswer, setCardAnswer] = useState<string | null>(null);
  // Read while the browser selection still exists.
  const chunkId = useMemo(
    () => (selection?.surface === "reading" ? selectedChunkId(window.getSelection()) : undefined),
    [selection],
  );

  function close() {
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  }

  async function highlight(text: string) {
    close();
    const start = chunks.find((c) => c.id === chunkId)?.text.indexOf(text) ?? -1;
    try {
      await createHighlight({
        workspaceId,
        sourceId,
        ...(chunkId ? { chunkId } : {}),
        text,
        color: "var(--color-accent)",
        // Rendered text does not always appear verbatim in the markdown.
        spanStart: Math.max(start, 0),
        spanEnd: start < 0 ? 0 : start + text.length,
      });
    } catch {
      toast({ variant: "error", title: pick("Vurgu kaydedilemedi", "Could not save the highlight") });
    }
  }

  async function note(quote: string) {
    close();
    const title = pick(`${sourceTitle} notları`, `Notes on ${sourceTitle}`).replace(/\s+/g, " ").trim();
    try {
      await addQuoteToDocumentNote({ workspaceId, sourceId, title, quote });
      toast({ variant: "success", title: pick("Nota eklendi", "Added to note") });
    } catch {
      toast({ variant: "error", title: pick("Nota eklenemedi", "Could not add to note") });
    }
  }

  return (
    <>
      {selection ? (
        <SelectionPopover
          selection={selection}
          onAsk={() => {
            const { text } = selection;
            setSelection(null);
            onAsk(text);
          }}
          onHighlight={() => void highlight(selection.text)}
          onNote={() => void note(selection.text)}
          onCard={() => {
            setCardAnswer(selection.text);
            close();
          }}
          onClose={() => setSelection(null)}
        />
      ) : null}
      {cardAnswer !== null ? (
        <FlashcardEditModal
          open
          onClose={() => setCardAnswer(null)}
          card={null}
          createIn={{ workspaceId, deckId: "", sourceId, answer: cardAnswer }}
        />
      ) : null}
    </>
  );
}

const ACTION =
  "inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[12.5px] text-ink hover:bg-paper-2";

function SelectionPopover({
  selection,
  onAsk,
  onHighlight,
  onNote,
  onCard,
  onClose,
}: {
  selection: NonNullable<SelectionData>;
  onAsk: () => void;
  onHighlight: () => void;
  onNote: () => void;
  onCard: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("reader");
  const toolbarRef = useRef<HTMLDivElement>(null);
  const reading = selection.surface === "reading";

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const { offsetWidth: width, offsetHeight: height } = toolbar;
    const left = Math.max(8, Math.min(selection.x - width / 2, window.innerWidth - width - 8));
    const preferredTop = selection.y - height >= 8 ? selection.y - height : selection.y + 16;
    const top = Math.max(8, Math.min(preferredTop, window.innerHeight - height - 8));
    toolbar.style.left = `${left}px`;
    toolbar.style.top = `${top}px`;
  }, [selection]);

  useEffect(() => {
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  useEffect(() => {
    if (!reading) return;
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== "a") return;
      event.preventDefault();
      onAsk();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reading, onAsk]);

  return (
    <div
      ref={toolbarRef}
      className="fixed z-30 max-w-[calc(100vw-16px)] rounded-lg border border-rule bg-paper p-1 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.35)]"
      onMouseDown={(event) => event.preventDefault()}
      role="toolbar"
      aria-label={t("secim_aksiyonlari")}
    >
      <div className="flex flex-wrap items-center gap-0.5">
        <button type="button" onClick={onAsk} className={ACTION}>
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          {t("bunu_sor")}
          {reading && <Kbd className="ml-1">⌘⇧A</Kbd>}
        </button>
        {reading && (
          <>
            <span className="h-4 w-px bg-rule" />
            <button type="button" onClick={onHighlight} className={ACTION}>
              <Highlighter className="h-3.5 w-3.5" aria-hidden />
              {t("highlight")}
            </button>
            <button type="button" onClick={onNote} className={ACTION}>
              <NotebookPen className="h-3.5 w-3.5" aria-hidden />
              {t("not")}
            </button>
            <button type="button" onClick={onCard} className={ACTION}>
              <SquareStack className="h-3.5 w-3.5" aria-hidden />
              {t("karta_ekle")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
