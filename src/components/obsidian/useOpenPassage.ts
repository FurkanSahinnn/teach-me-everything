"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { locateExcerpt } from "@/lib/ai/obsidian";
import { getNote } from "@/lib/db/notes";
import type { Passage } from "@/lib/obsidian/types";

/** What the user is told when the note is gone or changed, as [Turkish, English]. */
export type OpenPassageCopy = {
  missing: readonly [string, string];
  changed: readonly [string, string];
};

const CHAT_COPY: OpenPassageCopy = {
  missing: [
    "Bu not artık çalışma alanında yok. Gönderilen alıntı yanıtın altında listelenmeye devam ediyor.",
    "This note is no longer in the workspace. The excerpt that was sent is still listed under the answer.",
  ],
  changed: [
    "Not bu yanıttan sonra değişti; kayıtlı satırda açılıyor.",
    "The note changed after this answer, so it opens at the saved line.",
  ],
};

/**
 * Opens a saved passage in the notes page. The note may have changed, lost
 * its vault binding (backup restore) or been deleted: open what still
 * exists, otherwise explain. Never throws.
 */
export function useOpenPassage(
  workspaceId: string,
  copy: OpenPassageCopy = CHAT_COPY,
): (passage: Passage) => void {
  const pick = useLocalePick();
  const router = useRouter();
  const { toast } = useToast();
  const { missing: missingCopy, changed: changedCopy } = copy;
  return useCallback((passage: Passage) => {
    const missing = () => toast({ variant: "info", title: pick(...missingCopy) });
    void (async () => {
      try {
        const target = locateExcerpt(await getNote(passage.id), passage, workspaceId);
        if (target.kind === "missing") return missing();
        if (target.kind === "changed") toast({ variant: "info", title: pick(...changedCopy) });
        router.push(`/w/${workspaceId}/notes?id=${encodeURIComponent(passage.id)}&line=${target.line}`);
      } catch {
        missing();
      }
    })();
  }, [pick, router, toast, workspaceId, missingCopy, changedCopy]);
}
