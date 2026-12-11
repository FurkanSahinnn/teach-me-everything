"use client";

import { ArrowRight, Trash2 } from "lucide-react";
import { useLocale } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDeleteModal } from "@/components/ui/ConfirmDeleteModal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { ArticleAnalysisRecord } from "@/lib/article-analysis/types";
import { deleteAnalysis } from "@/lib/db/article-analyses";
import { AnalysisStatusBadge } from "./AnalysisStatusBadge";

export function AnalysisCard({ analysis }: { analysis: ArticleAnalysisRecord }) {
  const pick = useLocalePick();
  const locale = useLocale();
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const summary = analysis.brief?.thesis.text ?? analysis.payload?.tldr ?? analysis.errorMessage;
  const date = new Date(analysis.createdAt);

  return (
    <article className="flex min-w-0 items-start gap-2 rounded-2xl border border-rule bg-paper-2 p-3.5 sm:p-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-ink-3">
          <AnalysisStatusBadge status={analysis.status} />
          <time dateTime={date.toISOString()}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date)}</time>
        </div>
        <h3 className="mt-2 font-serif text-xl leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">
          <Link href={`/w/${analysis.workspaceId}/analysis/${analysis.id}`}
            className="rounded decoration-accent-soft underline-offset-4 hover:text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            {analysis.title}<ArrowRight className="ml-1.5 inline size-4 text-accent-ink" aria-hidden />
          </Link>
        </h3>
        {summary ? <p className="mt-1.5 line-clamp-3 text-sm leading-5 text-ink-3 [overflow-wrap:anywhere]">{summary}</p> : null}
      </div>
      <button type="button" onClick={() => setConfirmOpen(true)}
        aria-label={pick(`${analysis.title} analizini sil`, `Delete analysis for ${analysis.title}`)}
        className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-paper-3 hover:text-err focus-visible:outline-2 focus-visible:outline-accent">
        <Trash2 className="size-4" aria-hidden />
      </button>
      <ConfirmDeleteModal open={confirmOpen} onClose={() => setConfirmOpen(false)}
        title={pick("Analizi sil", "Delete analysis")}
        description={pick(`“${analysis.title}” analizi ve asistan geçmişi kalıcı olarak silinecek.`, `The analysis and assistant history for “${analysis.title}” will be permanently deleted.`)}
        confirmText={analysis.title}
        confirmInputLabel={<>{pick("Onaylamak için analiz adını yaz. ", "Type the analysis title to confirm. ")}<strong>{analysis.title}</strong></>}
        confirmButtonLabel={pick("Kalıcı olarak sil", "Delete permanently")}
        cancelButtonLabel={pick("İptal", "Cancel")}
        onConfirm={async () => {
          await deleteAnalysis(analysis.id);
          toast({ variant: "info", title: pick("Analiz silindi", "Analysis deleted") });
          setConfirmOpen(false);
        }} />
    </article>
  );
}
