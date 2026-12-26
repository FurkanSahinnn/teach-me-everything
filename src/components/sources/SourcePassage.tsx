"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { ArrowRight, BookOpen, ChevronDown, MessageSquare } from "@/components/icons";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useSourcePassage } from "@/lib/db/hooks";
import type { SourcePassageQuery } from "@/lib/db/source-passage";
import { updateSourceReaderView } from "@/lib/db/sources";
import { markdownToPlainText } from "@/lib/markdown/plain-text";
import { cn } from "@/lib/utils/cn";
import { useTutorQuestion } from "@/stores/tutor-question";

const ACTION =
  "inline-flex items-center gap-1.5 rounded-xs text-xs font-semibold text-accent-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent";
/** Enough to show what is meant; the chat reads the source itself. */
const QUOTE_LIMIT = 700;

function excerpt(text: string): string {
  // Chunks are Markdown, but the chat shows and sends a quote as it is.
  const plain = markdownToPlainText(text);
  if (plain.length <= QUOTE_LIMIT) return plain;
  return `${plain.slice(0, QUOTE_LIMIT).replace(/\s+\S*$/, "")}…`;
}

type Props = SourcePassageQuery & {
  /** Opens the source's chat with this text in the composer, unsent. */
  ask?: { label: string; draft: string };
  className?: string;
};

/**
 * Leads from a card or question back to the passage it was made from. Shows
 * nothing when the source is gone or was never known.
 */
export function SourcePassage({ ask, className, ...query }: Props) {
  const pick = useLocalePick();
  const router = useRouter();
  const textId = useId();
  const [open, setOpen] = useState(false);
  const found = useSourcePassage(query);
  if (!found) return null;

  const { source, chunk, exact } = found;
  const title = pick(source.title, source.titleEn ?? source.title);
  const section = query.section ?? chunk?.section;
  const page = chunk?.page === undefined
    ? undefined
    : source.type === "pptx" ? pick(`slayt ${chunk.page}`, `slide ${chunk.page}`) : pick(`s. ${chunk.page}`, `p. ${chunk.page}`);
  const label = [title, section, page].filter(Boolean).join(" · ");
  const reader = `/w/${source.workspaceId}/read/${source.id}`;
  const href = source.noteId
    ? `/w/${source.workspaceId}/notes?id=${encodeURIComponent(source.noteId)}`
    : chunk ? `${reader}?chunk=${encodeURIComponent(chunk.id)}` : reader;

  async function askTutor(draft: string) {
    const quote = chunk && exact ? excerpt(chunk.text) : "";
    useTutorQuestion.getState().setPending({
      sourceId: source.id,
      draft,
      ...(quote ? { quote } : {}),
    });
    // The chat may be folded away from an earlier visit; failing to unfold it is no reason to stay here.
    await updateSourceReaderView(source.id, { panelCollapsed: false }).catch(() => {});
    router.push(`${reader}?tab=chat`);
  }

  return (
    <div className={cn("min-w-0 rounded-xl border border-rule bg-paper px-3.5 py-3", className)}>
      <p className="flex items-center gap-1.5 text-xs text-ink-3">
        <BookOpen className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate" title={label}>{label}</span>
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {chunk ? (
          <button type="button" className={ACTION} aria-expanded={open} {...(open ? { "aria-controls": textId } : {})} onClick={() => setOpen(!open)}>
            <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
            {exact
              ? open ? pick("Pasajı gizle", "Hide passage") : pick("Pasajı göster", "Show passage")
              : open ? pick("Bölümü gizle", "Hide section") : pick("Bölümün başını göster", "Show start of section")}
          </button>
        ) : null}
        <Link href={href} className={ACTION}>
          {pick("Kaynakta aç", "Open in source")} <ArrowRight className="size-3.5" aria-hidden />
        </Link>
        {ask && source.ingestStatus === "ready" ? (
          <button type="button" className={ACTION} onClick={() => void askTutor(ask.draft)}>
            <MessageSquare className="size-3.5" aria-hidden /> {ask.label}
          </button>
        ) : null}
      </div>
      {chunk && open ? (
        <div
          id={textId}
          role="region"
          aria-label={pick("Kaynaktaki metin", "Text in the source")}
          tabIndex={0}
          className="mt-3 max-h-72 overflow-y-auto border-t border-rule-soft pt-3 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <MarkdownPreview text={chunk.text} className="text-sm leading-6" />
        </div>
      ) : null}
    </div>
  );
}
