"use client";

import { Highlighter, NotebookPen, Sparkles, SquareStack } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { FlashcardEditModal } from "@/components/flashcards/FlashcardEditModal";
import { addQuoteToDocumentNote } from "@/components/notebook/quote-to-note";
import { selectedChunkId, selectedChunkSpan } from "@/components/notebook/reader-highlights";
import { ReaderFloatingToolbar, TOOLBAR_ACTION } from "@/components/notebook/ReaderFloatingToolbar";
import { readPdfSelection } from "@/components/sources/pdf-text-layer";
import { Kbd } from "@/components/ui/Kbd";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { createHighlight, type HighlightInput } from "@/lib/db/highlights";
import type { ChunkRecord } from "@/lib/db/types";
import { chunksOnPages, flowPdfText, linkToChunk } from "@/lib/reader/quote-match";
import { useSelection, type SelectionData } from "@/stores/selection";

type HighlightPlace = Pick<HighlightInput, "chunkId" | "spanStart" | "spanEnd" | "pdfRects">;

/** Where the current browser selection is, in the terms a highlight stores. */
function selectedPlace(surface: NonNullable<SelectionData>["surface"], chunks: ChunkRecord[]): HighlightPlace {
  const selection = window.getSelection();
  if (surface === "pdf") {
    const pdf = readPdfSelection(selection);
    if (!pdf) throw new Error("The selection has no text on a PDF page.");
    const span = linkToChunk(chunksOnPages(chunks, pdf.firstPage, pdf.lastPage), pdf.quote);
    return { spanStart: 0, spanEnd: 0, ...span, pdfRects: pdf.rects };
  }
  const chunkId = selectedChunkId(selection);
  // Rendered text does not always appear in the markdown.
  return { spanStart: 0, spanEnd: 0, ...(chunkId ? { chunkId } : {}), ...selectedChunkSpan(selection, chunks) };
}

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

  function close() {
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  }

  async function highlight(surface: NonNullable<SelectionData>["surface"], text: string) {
    try {
      // Read while the browser selection still exists.
      const place = selectedPlace(surface, chunks);
      close();
      await createHighlight({ workspaceId, sourceId, text, color: "var(--color-accent)", ...place });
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

  // A PDF breaks every line; what is stored should read as running text.
  const text = selection?.surface === "pdf" ? flowPdfText(selection.text, chunks) : selection?.text ?? "";

  return (
    <>
      {selection ? (
        <SelectionPopover
          selection={selection}
          onAsk={() => {
            setSelection(null);
            onAsk(selection.text);
          }}
          onHighlight={() => void highlight(selection.surface, text)}
          onNote={() => void note(text)}
          onCard={() => {
            setCardAnswer(text);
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

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== "a") return;
      event.preventDefault();
      onAsk();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAsk]);

  return (
    <ReaderFloatingToolbar x={selection.x} y={selection.y} label={t("secim_aksiyonlari")} onClose={onClose}>
      <button type="button" onClick={onAsk} className={TOOLBAR_ACTION}>
        <Sparkles className="h-3.5 w-3.5" aria-hidden />
        {t("bunu_sor")}
        <Kbd className="ml-1">⌘⇧A</Kbd>
      </button>
      <span className="h-4 w-px bg-rule" />
      <button type="button" onClick={onHighlight} className={TOOLBAR_ACTION}>
        <Highlighter className="h-3.5 w-3.5" aria-hidden />
        {t("highlight")}
      </button>
      <button type="button" onClick={onNote} className={TOOLBAR_ACTION}>
        <NotebookPen className="h-3.5 w-3.5" aria-hidden />
        {t("not")}
      </button>
      <button type="button" onClick={onCard} className={TOOLBAR_ACTION}>
        <SquareStack className="h-3.5 w-3.5" aria-hidden />
        {t("karta_ekle")}
      </button>
    </ReaderFloatingToolbar>
  );
}
