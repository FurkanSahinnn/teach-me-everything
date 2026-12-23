"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useLocale } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { AnalysisStatusBadge } from "@/components/article-analysis/AnalysisStatusBadge";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { findChatOption } from "@/lib/ai/model-options";
import { useCrossAnalysisRunner } from "@/lib/ai/runners/cross-analysis-runner";
import type { ArticleAnalysisRecord } from "@/lib/article-analysis/types";
import type { CrossAnalysisRecord } from "@/lib/cross-analysis/types";
import { ComparisonActions } from "./ComparisonActions";
import { ComparisonTable } from "./ComparisonTable";
import { ContradictionList } from "./ContradictionList";
import { comparableAnalyses, PART_LABELS } from "./labels";
import { RunProgress } from "./RunProgress";

type Props = {
  comparison: CrossAnalysisRecord;
  analyses: ArticleAnalysisRecord[];
  // Sources still in the workspace.
  sourceIds: ReadonlySet<string>;
  onNewRun: (analysisIds: string[]) => void;
  onDeleted: () => void;
};

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-6">
      <h2 id={id} className="mb-3 font-serif text-xl text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Points({ title, points }: { title: string; points: string[] }) {
  if (!points.length) return null;
  return (
    <div className="min-w-0 rounded-2xl border border-rule bg-paper-2 p-4">
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm">
        {points.map((point, i) => <li key={i}><MarkdownPreview text={point} /></li>)}
      </ul>
    </div>
  );
}

export function ComparisonView({ comparison, analyses, sourceIds, onNewRun, onDeleted }: Props) {
  const pick = useLocalePick();
  const locale = useLocale();
  const { state, retry, cancel } = useCrossAnalysisRunner();
  const { payload, papers, status, workspaceId } = comparison;
  const present = new Set(analyses.map((a) => a.id));
  const usable = new Set(comparableAnalyses(analyses).map((a) => a.id));
  const canRetry = comparison.analysisIds.every((id) => usable.has(id));
  const missing = payload?.missing ?? [];
  const running = state.phase === "running";
  const date = new Date(comparison.createdAt);
  const models = [...new Set(Object.values(comparison.modelSnapshot))].map((id) => findChatOption(id)?.label ?? id);
  const titleOf = (analysisId: string): string => papers.find((p) => p.analysisId === analysisId)?.title ?? analysisId;
  const technical = comparison.fallbackReason ?? comparison.errorMessage;

  return (
    <>
      <header className="rounded-3xl border border-accent-soft bg-paper-2 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_74%)] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
            <AnalysisStatusBadge status={status} />
            <time dateTime={date.toISOString()}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date)}</time>
            <span>{comparison.targetLang === "tr" ? pick("Türkçe", "Turkish") : pick("İngilizce", "English")}</span>
            {comparison.usage.costUsd ? <span className="tabular-nums">{pick("Yaklaşık maliyet", "Estimated cost")} ~{comparison.usage.costUsd.toFixed(3)} USD</span> : null}
            <span className="[overflow-wrap:anywhere]">{models.join(", ")}</span>
          </div>
          <ComparisonActions comparison={comparison} onDeleted={onDeleted} />
        </div>
        <h1 className="mt-2 font-serif text-[clamp(1.6rem,3.5vw,2.4rem)] leading-[1.15] tracking-tight text-ink [overflow-wrap:anywhere]">{comparison.title}</h1>
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {papers.map((paper) => (
            <li key={paper.analysisId} className="rounded-lg border border-rule bg-paper px-2.5 py-1 text-xs text-ink [overflow-wrap:anywhere]">
              {paper.title}
              {present.has(paper.analysisId) ? null : <span className="text-ink-3"> ({pick("analizi silinmiş", "analysis deleted")})</span>}
            </li>
          ))}
        </ul>
      </header>

      {running ? (
        <div className="mt-4 space-y-2">
          <RunProgress state={state} />
          <p className="text-xs text-ink-3">
            {pick("Bu sayfadan ayrılırsan işlem durur; biten bölümler kayıtlı kalır.", "Leaving this page stops the run; finished parts stay saved.")}
          </p>
          <Button variant="ghost" size="sm" onClick={cancel}>{pick("Durdur", "Stop")}</Button>
        </div>
      ) : status === "generating" ? (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-xl border border-accent-soft bg-accent-wash p-3 text-sm text-accent-ink">
          <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />{pick("Karşılaştırma hazırlanıyor…", "The comparison is being prepared…")}
        </p>
      ) : status === "draft" || status === "error" ? (
        <div className="mt-4 rounded-2xl border border-warn/45 bg-warn/10 p-4 text-sm text-ink [overflow-wrap:anywhere]">
          <p className="font-semibold">
            {missing.length
              ? pick(`Taslak. Eksik olan: ${missing.map((part) => PART_LABELS[part][0]).join(" ve ")}.`,
                  `Draft. Missing: ${missing.map((part) => PART_LABELS[part][1]).join(" and ")}.`)
              : pick("Karşılaştırma tamamlanamadı.", "The comparison did not finish.")}
          </p>
          <p className="mt-1 text-ink-3">
            {canRetry
              ? pick("Yeniden denemek yalnızca eksik bölümü çalıştırır ve seçili modelinle ücret oluşturabilir.",
                  "Trying again runs only the missing part and may cost money with your selected model.")
              : pick("Makalelerden birinin analizi artık yok, bu yüzden aynı karşılaştırma yeniden denenemez.",
                  "One of the paper analyses is gone, so this comparison cannot be retried.")}
          </p>
          <div className="mt-2">
            {canRetry ? (
              <Button variant="ghost" size="sm" className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none"
                onClick={() => void retry(comparison)}>
                <RefreshCw className="size-4" aria-hidden />{pick("Yeniden dene", "Try again")}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => onNewRun(comparison.analysisIds.filter((id) => usable.has(id)))}>
                {pick("Yeni karşılaştırma", "New comparison")}
              </Button>
            )}
          </div>
          {technical ? (
            <details className="mt-2 text-xs text-ink-3">
              <summary className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-accent">{pick("Hata ayrıntısı", "Error details")}</summary>
              <p className="mt-1">{technical}</p>
            </details>
          ) : null}
        </div>
      ) : null}
      {state.phase === "error" ? (
        <p role="alert" className="mt-3 rounded-xl border border-err/35 bg-err/10 px-3 py-2 text-sm text-ink [overflow-wrap:anywhere]">{state.error}</p>
      ) : null}

      {payload ? (
        <>
          {!missing.includes("synthesis") ? (
            <>
              <Section id="cross-synthesis" title={pick("Genel özet", "Overall summary")}>
                <div className="rounded-2xl border border-rule bg-paper-2 p-4 text-sm">
                  {payload.synthesis ? <MarkdownPreview text={payload.synthesis} />
                    : <p className="text-ink-3">{pick("Model bir özet yazmadı.", "The model wrote no summary.")}</p>}
                </div>
              </Section>
              {payload.consensus.length || payload.divergences.length ? (
                <Section id="cross-agreement" title={pick("Ortak noktalar ve farklar", "Agreements and differences")}>
                  <div className="grid gap-3 @2xl:grid-cols-2">
                    <Points title={pick("Hepsinin desteklediği", "What they agree on")} points={payload.consensus} />
                    <Points title={pick("Farklı yaklaştıkları (çelişki değil)", "Where they differ (not a contradiction)")} points={payload.divergences} />
                  </div>
                </Section>
              ) : null}
            </>
          ) : null}
          {!missing.includes("contradictions") ? (
            <Section id="cross-contradictions" title={pick("Çelişkiler", "Contradictions")}>
              {payload.contradictions.length ? (
                <ContradictionList contradictions={payload.contradictions} papers={papers} workspaceId={workspaceId} sourceIds={sourceIds} />
              ) : (
                <p className="rounded-2xl border border-rule bg-paper-2 p-4 text-sm text-ink-3">
                  {pick("Bu makaleler arasında çelişki bulunmadı.", "No contradictions were found between these papers.")}
                </p>
              )}
            </Section>
          ) : null}
          <Section id="cross-table" title={pick("Yan yana", "Side by side")}>
            <ComparisonTable matrix={payload.matrix} />
          </Section>
          {!missing.includes("synthesis") && payload.readingOrder.length ? (
            <Section id="cross-order" title={pick("Önerilen okuma sırası", "Suggested reading order")}>
              <ol className="space-y-2">
                {payload.readingOrder.map((step, i) => (
                  <li key={step.analysisId} className="flex gap-3 rounded-2xl border border-rule bg-paper-2 p-3.5 [overflow-wrap:anywhere]">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-wash text-sm font-semibold text-accent-ink" aria-hidden>{i + 1}</span>
                    <div className="min-w-0">
                      {present.has(step.analysisId) ? (
                        <Link href={`/w/${workspaceId}/analysis/${step.analysisId}`}
                          aria-label={pick(`${titleOf(step.analysisId)}: analizi aç`, `${titleOf(step.analysisId)}: open analysis`)}
                          className="rounded font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                          {titleOf(step.analysisId)}
                        </Link>
                      ) : (
                        <p className="font-semibold text-ink">{titleOf(step.analysisId)} <span className="font-normal text-ink-3">({pick("analizi silinmiş", "analysis deleted")})</span></p>
                      )}
                      {step.why ? <MarkdownPreview text={step.why} className="mt-1 text-sm" /> : null}
                    </div>
                  </li>
                ))}
              </ol>
            </Section>
          ) : null}
        </>
      ) : null}
    </>
  );
}
