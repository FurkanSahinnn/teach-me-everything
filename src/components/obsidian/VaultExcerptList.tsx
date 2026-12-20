"use client";

import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import { NotebookPen } from "@/components/icons";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { locateExcerpt } from "@/lib/ai/obsidian";
import { getNote } from "@/lib/db/notes";
import type { Passage } from "@/lib/obsidian/types";

/**
 * Opens a saved vault excerpt in the notes page. The note may have changed,
 * lost its vault binding (backup restore) or been deleted: open what still
 * exists, otherwise explain. Never throws.
 */
export function useOpenVaultExcerpt(workspaceId: string): (passage: Passage) => void {
  const pick = useLocalePick();
  const router = useRouter();
  const { toast } = useToast();
  return useCallback((passage: Passage) => {
    const missing = () => toast({
      variant: "info",
      title: pick(
        "Bu not artık çalışma alanında yok. Gönderilen alıntı yanıtın altında listelenmeye devam ediyor.",
        "This note is no longer in the workspace. The excerpt that was sent is still listed under the answer.",
      ),
    });
    void (async () => {
      try {
        const target = locateExcerpt(await getNote(passage.id), passage, workspaceId);
        if (target.kind === "missing") return missing();
        if (target.kind === "changed") {
          toast({
            variant: "info",
            title: pick(
              "Not bu yanıttan sonra değişti; kayıtlı satırda açılıyor.",
              "The note changed after this answer, so it opens at the saved line.",
            ),
          });
        }
        router.push(`/w/${workspaceId}/notes?id=${encodeURIComponent(passage.id)}&line=${target.line}`);
      } catch {
        missing();
      }
    })();
  }, [pick, router, toast, workspaceId]);
}

type Props = {
  passages: readonly Passage[];
  onOpen?: (passage: Passage) => void;
  className?: string;
};

/** The exact vault excerpts sent with one answer, so the user can audit them. */
export function VaultExcerptList({ passages, onOpen, className }: Props) {
  const pick = useLocalePick();
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={listId}
        className="flex items-center gap-1.5 text-[11px] font-medium text-ink-3 hover:text-ink"
      >
        <NotebookPen className="size-3.5" aria-hidden />
        <span>{pick("Kasandan gönderilenler", "Sent from your vault")} ({passages.length})</span>
        <span aria-hidden className="text-ink-4">{open ? "▾" : "▸"}</span>
      </button>
      {open ? (
        <ol id={listId} className="mt-2 space-y-2">
          {passages.map((passage, i) => {
            const label = `[${i + 1}] ${passage.path}:${passage.line + 1}`;
            return (
              <li key={`${passage.id}-${passage.line}-${i}`} className="rounded-lg border border-rule bg-paper-2 px-3 py-2">
                {onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(passage)}
                    className="text-left text-xs font-semibold text-accent-ink underline-offset-2 hover:underline"
                  >
                    {label}
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-ink-2">{label}</span>
                )}
                <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-ink-2">{passage.text}</p>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
