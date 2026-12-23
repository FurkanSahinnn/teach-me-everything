"use client";

import { BookOpen, ChevronLeft, GitCompareArrows, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AnalysisCard } from "@/components/article-analysis/AnalysisCard";
import { AnalysisGenerateModal } from "@/components/article-analysis/AnalysisGenerateModal";
import { ANALYSIS_STATUS_LABELS } from "@/components/article-analysis/AnalysisStatusBadge";
import { CompareSetupDialog } from "@/components/cross-analysis/CompareSetupDialog";
import { ComparisonList } from "@/components/cross-analysis/ComparisonList";
import { ComparisonView } from "@/components/cross-analysis/ComparisonView";
import { comparableAnalyses, comparisonHref } from "@/components/cross-analysis/labels";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { AnalysisStatus } from "@/lib/article-analysis/types";
import { MIN_COMPARE_PAPERS } from "@/lib/cross-analysis/types";
import {
  useArticleAnalysesByWorkspace,
  useCrossAnalysesByWorkspace,
  useCrossAnalysis,
  useSources,
  useWorkspace,
} from "@/lib/db/hooks";
import { useRouteParams } from "@/lib/utils/route-params";

function searchKey(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ı", "i");
}

export default function AnalysisListPage() {
  const { id } = useRouteParams<{ id: string }>();
  const workspaceId = id === "_" ? undefined : id;
  const router = useRouter();
  const pick = useLocalePick();
  const workspace = useWorkspace(workspaceId);
  const analyses = useArticleAnalysesByWorkspace(workspaceId);
  const comparisons = useCrossAnalysesByWorkspace(workspaceId);
  const compareId = useSearchParams().get("compare") ?? undefined;
  const comparison = useCrossAnalysis(compareId);
  const sources = useSources(workspaceId);
  // Preselected papers while the setup dialog is open.
  const [compareSetup, setCompareSetup] = useState<{ ids?: string[] } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<AnalysisStatus | "all">("all");
  if (workspace === null) notFound();

  const term = searchKey(query.trim());
  const visible = (analyses ?? []).filter((analysis) =>
    (status === "all" || analysis.status === status) &&
    (!term || searchKey(analysis.title).includes(term)),
  );
  const title = pick("Makale analizi", "Article analysis");
  const availableStatuses = (["ready", "draft", "generating", "error"] as const).filter(
    (value) => value === status || analyses?.some((analysis) => analysis.status === value),
  );

  const finished = comparableAnalyses(analyses ?? []);
  const canCompare = finished.length >= MIN_COMPARE_PAPERS;
  const compareDialog = workspaceId && compareSetup ? (
    <CompareSetupDialog workspaceId={workspaceId} analyses={finished}
      {...(compareSetup.ids ? { initialIds: compareSetup.ids } : {})}
      onClose={() => setCompareSetup(null)}
      onCreated={(comparisonId) => {
        setCompareSetup(null);
        router.push(comparisonHref(workspaceId, comparisonId));
      }}
    />
  ) : null;

  if (compareId) {
    const shown = comparison && comparison.workspaceId === workspaceId ? comparison : null;
    const loading = comparison === undefined || !analyses || !sources || !workspace;
    const listHref = `/w/${workspaceId}/analysis`;
    return (
      <AppShell workspaceId={workspaceId} title={shown?.title ?? title}
        breadcrumb={workspace && shown ? [pick(workspace.name, workspace.nameEn ?? workspace.name), title, shown.title] : [title]}>
        <div className="@container mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 lg:px-9 lg:py-7">
          <Link href={listHref} className="mb-3 inline-flex min-h-8 items-center gap-1 rounded-md text-sm font-medium text-ink-3 hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <ChevronLeft className="size-4" aria-hidden />{pick("Tüm analizler", "All analyses")}
          </Link>
          {loading ? <Skeleton height={185} /> : shown ? (
            <ComparisonView key={shown.id} comparison={shown} analyses={analyses} sourceIds={new Set(sources.map((source) => source.id))}
              onNewRun={(ids) => setCompareSetup({ ids })} onDeleted={() => router.replace(listHref)} />
          ) : (
            <h1 className="rounded-2xl border border-rule bg-paper-2 p-5 text-xl text-ink">{pick("Karşılaştırma bulunamadı.", "Comparison not found.")}</h1>
          )}
        </div>
        {compareDialog}
      </AppShell>
    );
  }

  return (
    <AppShell workspaceId={workspaceId} title={title}
      breadcrumb={workspace ? [pick(workspace.name, workspace.nameEn ?? workspace.name), title] : [title]}>
      <div className="@container mx-auto max-w-[1160px] px-4 py-5 sm:px-6 lg:px-9 lg:py-7">
        <header className="relative overflow-hidden rounded-3xl border border-accent-soft bg-paper-2 p-5 sm:p-7">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_74%)]" aria-hidden />
          <div className="relative flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0">
              <span className="mb-4 grid size-11 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
                <BookOpen className="size-5" aria-hidden />
              </span>
              <h1 className="font-serif text-[clamp(1.9rem,4.5vw,3rem)] leading-none tracking-tight text-ink">{title}</h1>
              <p className="mt-3 max-w-[60ch] text-sm leading-6 text-ink-3">
                {pick("Bir makalenin ana fikrini, yöntemini, bulgularını ve sınırlarını kaynak pasajlarıyla birlikte incele.",
                  "Read a paper’s central idea, method, findings, and limitations alongside passages from the source.")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canCompare ? (
                <Button variant="ghost" className="border-rule bg-paper font-semibold text-ink shadow-none"
                  onClick={() => setCompareSetup({})} disabled={!workspace}>
                  <GitCompareArrows className="size-4" aria-hidden />{pick("Karşılaştır", "Compare")}
                </Button>
              ) : null}
              <Button variant="ghost" className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none"
                onClick={() => setModalOpen(true)} disabled={!workspace}>
                <Sparkles className="size-4" aria-hidden />{pick("Analiz et", "Analyze")}
              </Button>
            </div>
          </div>
        </header>

        {analyses?.length && !canCompare ? (
          <p className="mt-3 text-sm text-ink-3">
            {pick(`Makaleleri karşılaştırmak için en az ${MIN_COMPARE_PAPERS} tamamlanmış analiz gerekir (şu an ${finished.length}).`,
              `Comparing papers needs at least ${MIN_COMPARE_PAPERS} finished analyses (you have ${finished.length}).`)}
          </p>
        ) : null}

        {!analyses || !workspace ? <div className="mt-5"><Skeleton height={164} /></div> : analyses.length ? (
          <section aria-labelledby="analysis-library" className="mt-6">
            <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 id="analysis-library" className="font-serif text-xl text-ink">{pick("Kayıtlı analizler", "Saved analyses")}</h2>
                <span role="status" className="text-xs text-ink-3">{visible.length} / {analyses.length}</span>
              </div>
              <div className="flex w-full flex-wrap gap-2 @2xl:w-auto">
                <label className="flex min-w-0 flex-[1_1_11rem] items-center gap-2 rounded-lg border border-rule bg-paper-2 px-3 focus-within:border-accent">
                  <Search className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                  <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
                    aria-label={pick("Analizlerde ara", "Search analyses")} placeholder={pick("Analizlerde ara…", "Search analyses…")}
                    className="min-h-9 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
                </label>
                <select aria-label={pick("Analiz durumu", "Analysis status")} value={status}
                  onChange={(event) => setStatus(event.target.value as AnalysisStatus | "all")}
                  className="min-h-9 max-w-full rounded-lg border border-rule bg-paper-2 px-2.5 text-xs font-semibold text-ink focus-visible:outline-2 focus-visible:outline-accent">
                  <option value="all">{pick("Tüm durumlar", "All statuses")}</option>
                  {availableStatuses.map((value) => {
                    const [tr, en] = ANALYSIS_STATUS_LABELS[value];
                    return <option key={value} value={value}>{pick(tr, en)}</option>;
                  })}
                </select>
              </div>
            </header>
            {visible.length ? (
              <div className="grid gap-3 @2xl:grid-cols-2">
                {visible.map((analysis) => <AnalysisCard key={analysis.id} analysis={analysis} />)}
              </div>
            ) : (
              <p className="rounded-2xl border border-rule bg-paper-2 p-4 text-sm text-ink-3">{pick("Filtrelere uyan analiz yok.", "No analyses match your filters.")}</p>
            )}
          </section>
        ) : (
          <p className="mt-5 rounded-2xl border border-rule bg-paper-2 p-4 text-sm text-ink-3">
            {pick("İlk analiz için kayıtlı bir makale seçebilir veya yeni bir PDF ekleyebilirsin.",
              "Choose a saved paper or upload a PDF to create your first analysis.")}
          </p>
        )}
        {analyses && workspace ? (
          comparisons ? <ComparisonList comparisons={comparisons} canCompare={canCompare} onCompare={() => setCompareSetup({})} />
            : <div className="mt-6"><Skeleton height={104} /></div>
        ) : null}
      </div>
      {compareDialog}
      {workspaceId ? (
        <AnalysisGenerateModal open={modalOpen} onClose={() => setModalOpen(false)} workspaceId={workspaceId}
          onGenerated={(analysisId) => {
            setModalOpen(false);
            router.push(`/w/${workspaceId}/analysis/${analysisId}`);
          }}
        />
      ) : null}
    </AppShell>
  );
}
