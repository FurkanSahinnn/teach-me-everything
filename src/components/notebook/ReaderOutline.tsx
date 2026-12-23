"use client";

import { ChevronDown, List, PencilLine, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { deleteHighlight } from "@/lib/db/highlights";
import { createNote } from "@/lib/db/notes";
import type { ChunkRecord, HighlightRecord } from "@/lib/db/types";
import { buildHighlightExtractContent } from "@/lib/notes/daily";
import { buildReaderOutline } from "@/lib/reader/outline";
import { cn } from "@/lib/utils/cn";

// Outline lives in a topbar flyout (Tailwind UI flyout-menu pattern).
// Trigger button toggles a fade/slide panel; click-outside or Escape closes.
// Click-outside uses mousedown so it fires before any selection-clearing
// reactive logic on the doc — the panel always closes cleanly.
export function ReaderOutline({
  chunks,
  highlights,
  workspaceId,
  sourceId,
  onJump,
}: {
  chunks: ChunkRecord[];
  highlights: HighlightRecord[];
  workspaceId: string;
  sourceId: string;
  /** Scroll the reading view to an outline anchor. */
  onJump: (targetId: string) => void;
}) {
  const pick = useLocalePick();
  const t = useTranslations("reader");
  const tExtract = useTranslations("notes.highlight_extract");
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const sections = useMemo(() => buildReaderOutline(chunks), [chunks]);

  const handleExtract = useCallback(
    async (highlight: HighlightRecord) => {
      if (extractingId !== null) return;
      setExtractingId(highlight.id);
      try {
        const fallbackTitle = tExtract("fallback_title");
        const content = buildHighlightExtractContent({
          excerpt: highlight.text,
          sourceId,
          fallbackTitle,
        });
        const note = await createNote({ workspaceId, content });
        toast({
          title: tExtract("toast_created"),
          variant: "success",
        });
        // Route added in Phase 6.8 (`/w/[id]/notes`); link is the contract
        // even though the page lands a build later.
        router.push(`/w/${workspaceId}/notes?id=${note.id}`);
      } catch {
        toast({ variant: "error", title: pick("Not oluşturulamadı", "Could not create note") });
      } finally {
        setExtractingId(null);
      }
    },
    [extractingId, workspaceId, sourceId, router, toast, tExtract, pick],
  );

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent): void {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex items-center gap-1.5 rounded-md border border-rule bg-paper px-2.5 py-1.5 text-[12px] text-ink-2 transition-colors hover:bg-paper-2 hover:text-ink"
      >
        <List className="h-3.5 w-3.5" aria-hidden />
        <span className="font-mono uppercase tracking-[0.08em] text-[10.5px]">
          {t("icindekiler")}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-ink-4 transition-transform duration-150",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          ref={panelRef}
          role="menu"
          className="absolute right-0 z-30 mt-2 w-[340px] origin-top-right rounded-xl border border-rule bg-paper p-1 shadow-[0_18px_44px_-14px_rgba(0,0,0,0.4)]"
        >
          <div className="px-3 pt-2 pb-1.5">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-3">
              {t("icindekiler")}
            </span>
          </div>
          <nav className="max-h-[320px] overflow-y-auto px-1 pb-1 text-[13px]">
            {sections.length === 0 ? (
              <p className="px-3 py-3 text-[12px] text-ink-4">
                {pick(
                  "Henüz işlenmedi — outline ingest sonrası üretilir.",
                  "Not yet processed — outline appears after ingest.",
                )}
              </p>
            ) : (
              sections.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onJump(o.targetId);
                  }}
                  className={cn(
                    "block w-full rounded py-1.5 text-left text-[12.5px] text-ink-2 hover:bg-paper-2 hover:text-ink",
                    o.level === 1
                      ? "px-2 font-medium"
                      : o.level === 2
                        ? "px-3"
                        : "px-5 text-ink-3",
                  )}
                >
                  {o.label}
                </button>
              ))
            )}
          </nav>
          <div className="border-t border-rule px-3 py-2.5">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-3">
              {pick("Vurgular", "Highlights")} · {highlights.length}
            </div>
            {highlights.length === 0 ? (
              <p className="mt-2 text-[12px] text-ink-4">
                {pick("Metin seç → vurgu ekle.", "Select text → add highlight.")}
              </p>
            ) : (
              <ul className="mt-2 max-h-[180px] space-y-2 overflow-y-auto text-[12px]">
                {highlights.map((h) => (
                  <li
                    key={h.id}
                    className="group flex items-start justify-between gap-1.5 border-l-2 pl-2 text-ink-3"
                    style={{ borderColor: h.color }}
                  >
                    <span className="min-w-0 flex-1">
                      {h.text.length > 60 ? `${h.text.slice(0, 60)}…` : h.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleExtract(h)}
                      disabled={extractingId !== null}
                      aria-label={tExtract("button")}
                      title={tExtract("tooltip")}
                      data-testid="highlight-extract-note"
                      className="grid h-5 w-5 shrink-0 place-items-center rounded-[4px] text-ink-4 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-paper-3 hover:text-accent focus-visible:opacity-100 disabled:cursor-progress disabled:opacity-60"
                    >
                      <PencilLine className="h-3 w-3" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteHighlight(h.id).catch(() =>
                          toast({ variant: "error", title: pick("Vurgu silinemedi", "Could not remove highlight") }),
                        );
                      }}
                      aria-label={pick("Vurguyu kaldır", "Remove highlight")}
                      title={pick("Vurguyu kaldır", "Remove highlight")}
                      className="grid h-5 w-5 shrink-0 place-items-center rounded-[4px] text-ink-4 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-paper-3 hover:text-err focus-visible:opacity-100"
                    >
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
