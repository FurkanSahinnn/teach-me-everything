"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { ComparedPaper, Contradiction, ContradictionSide } from "@/lib/cross-analysis/types";
import { cn } from "@/lib/utils/cn";
import { KIND_LABELS } from "./labels";

type Props = {
  contradictions: Contradiction[];
  papers: ComparedPaper[];
  workspaceId: string;
  sourceIds: ReadonlySet<string>;
};

function Side({ side, paper, workspaceId, sourceIds }: {
  side: ContradictionSide;
  paper: ComparedPaper | undefined;
  workspaceId: string;
  sourceIds: ReadonlySet<string>;
}) {
  const pick = useLocalePick();
  const citation = side.citation;
  const sourceExists = paper ? sourceIds.has(paper.sourceId) : false;
  return (
    <div className="min-w-0 rounded-xl border border-rule-soft bg-paper p-3 [overflow-wrap:anywhere]">
      <p className="text-xs font-semibold text-ink-3">{paper?.title}</p>
      <p className="mt-1.5 text-sm leading-5 text-ink">{side.text}</p>
      {citation ? (
        <figure className="mt-2 border-l-2 border-accent-soft pl-2.5">
          <blockquote className="text-xs italic leading-5 text-ink-3">“{citation.quote}”</blockquote>
          <figcaption className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
            {citation.verification === "fuzzy" ? <span>{pick("Yaklaşık eşleşme", "Approximate match")}</span> : null}
            {!sourceExists ? <span>{pick("Kaynak silinmiş", "Source deleted")}</span>
              : citation.chunkId ? (
                <Link href={`/w/${workspaceId}/read/${paper?.sourceId}?chunk=${encodeURIComponent(citation.chunkId)}`}
                  className="inline-flex items-center gap-1 rounded font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                  {pick("Pasajı aç", "Open passage")}<ArrowUpRight className="size-3.5" aria-hidden />
                </Link>
              ) : null}
          </figcaption>
        </figure>
      ) : (
        <p className="mt-2 text-xs text-ink-3">{pick("Makaleden doğrulanmış bir alıntı yok.", "No verified quote from the paper.")}</p>
      )}
    </div>
  );
}

export function ContradictionList({ contradictions, papers, workspaceId, sourceIds }: Props) {
  const pick = useLocalePick();
  return (
    <ul className="space-y-3">
      {contradictions.map((item) => (
        <li key={`${item.a.ref}-${item.b.ref}`} className={cn("rounded-2xl border bg-paper-2 p-3.5 sm:p-4", item.grounded ? "border-rule" : "border-dashed border-rule")}>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className={cn("rounded-full border px-2 py-0.5 text-ink", item.kind === "direct" ? "border-err/40 bg-err/10" : "border-warn/45 bg-warn/10")}>
              {pick(...KIND_LABELS[item.kind])}
            </span>
            {item.grounded ? null : (
              <span className="rounded-full border border-dashed border-rule px-2 py-0.5 text-ink-3">
                {pick("Alıntıyla doğrulanamadı, dikkatli oku", "Not backed by quotes, read with care")}
              </span>
            )}
          </div>
          <MarkdownPreview text={item.explanation} className="mt-2 text-sm" />
          <div className="mt-2 grid gap-2 @2xl:grid-cols-2">
            {[item.a, item.b].map((side) => (
              <Side key={side.ref} side={side} paper={papers[side.paperIndex]} workspaceId={workspaceId} sourceIds={sourceIds} />
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
