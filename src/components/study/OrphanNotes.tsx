"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useLocalePick } from "@/i18n/IntlProvider";
import { deleteLessonNote } from "@/lib/db/study";
import type { LessonNoteRecord } from "@/lib/study/types";
import { useStudyAction } from "./useStudyAction";

/** Written notes whose lesson is no longer in any plan. */
export function OrphanNotes({ workspaceId, notes }: { workspaceId: string; notes: LessonNoteRecord[] }) {
  const pick = useLocalePick();
  const run = useStudyAction();
  const [removing, setRemoving] = useState<LessonNoteRecord | null>(null);
  if (notes.length === 0) return null;

  return (
    <section className="mt-8" aria-labelledby="orphan-notes">
      <h2 id="orphan-notes" className="mb-1 text-base font-semibold text-ink">
        {pick("Plan dışında kalan ders notları", "Lesson notes without a plan")}
      </h2>
      <p className="mb-3 text-[12.5px] leading-5 text-ink-3">
        {pick(
          "Bu notların dersi ya da planı silindi. Notlar duruyor.",
          "The lesson or plan of these notes was deleted. The notes are still here.",
        )}
      </p>
      <ul className="space-y-2">
        {notes.map((note) => (
          <li
            key={note.id}
            className="flex items-center justify-between gap-3 rounded-[10px] border border-rule bg-paper-2 px-3 py-2"
          >
            <Link
              href={`/w/${workspaceId}/study/${note.id}`}
              className="min-w-0 break-words text-[13.5px] text-ink hover:text-accent"
            >
              {note.title}
            </Link>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={pick(`“${note.title}” notunu sil`, `Delete the note “${note.title}”`)}
              onClick={() => setRemoving(note)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmModal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={pick("Not silinsin mi?", "Delete this note?")}
        description={pick(
          `“${removing?.title ?? ""}” kalıcı olarak silinir.`,
          `“${removing?.title ?? ""}” is deleted for good.`,
        )}
        confirmLabel={pick("Sil", "Delete")}
        cancelLabel={pick("Vazgeç", "Cancel")}
        onConfirm={() => {
          if (removing) run(() => deleteLessonNote(removing.id));
        }}
      />
    </section>
  );
}
