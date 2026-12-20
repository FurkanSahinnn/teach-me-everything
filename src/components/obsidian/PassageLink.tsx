"use client";

import { NotebookPen } from "@/components/icons";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { Passage } from "@/lib/obsidian/types";
import { cn } from "@/lib/utils/cn";
import { useOpenPassage, type OpenPassageCopy } from "./useOpenPassage";

const MATERIAL_COPY: OpenPassageCopy = {
  missing: [
    "Bu not artık çalışma alanında yok; dayandığı alıntı burada kalıyor.",
    "This note is no longer in the workspace; the excerpt it was based on stays here.",
  ],
  changed: [
    "Not bu içerik üretildikten sonra değişti; kayıtlı satırda açılıyor.",
    "The note changed after this was generated, so it opens at the saved line.",
  ],
};

type Props = {
  workspaceId: string;
  passage: Passage;
  /** Also show the saved excerpt, which stays readable if the note is gone. */
  showQuote?: boolean;
  className?: string;
};

/** Link from generated study material to the note passage it was made from. */
export function PassageLink({ workspaceId, passage, showQuote = false, className }: Props) {
  const pick = useLocalePick();
  const open = useOpenPassage(workspaceId, MATERIAL_COPY);
  const line = passage.line + 1;
  return (
    <div className={cn("min-w-0", className)}>
      <button
        type="button"
        onClick={() => open(passage)}
        aria-label={pick(`Notta aç: ${passage.path}, satır ${line}`, `Open in note: ${passage.path}, line ${line}`)}
        className="inline-flex max-w-full items-center gap-1.5 text-left text-xs font-semibold text-accent-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <NotebookPen className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">{`${passage.path}:${line}`}</span>
      </button>
      {showQuote ? (
        <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-xs leading-5 text-ink-3">{passage.text}</p>
      ) : null}
    </div>
  );
}
