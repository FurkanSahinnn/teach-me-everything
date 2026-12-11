"use client";

import { ArrowUpRight, ChevronLeft, FileDown, Loader2, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AnalysisDetailView } from "@/components/article-analysis/AnalysisDetailView";
import { AnalysisGenerateModal } from "@/components/article-analysis/AnalysisGenerateModal";
import { AnalysisStatusBadge } from "@/components/article-analysis/AnalysisStatusBadge";
import { ArticleBriefView } from "@/components/article-analysis/ArticleBriefView";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteModal } from "@/components/ui/ConfirmDeleteModal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { exportAnalysisAsPdf } from "@/lib/article-analysis/pdf-export";
import { deleteAnalysis } from "@/lib/db/article-analyses";
import { useArticleAnalysis, useSource, useWorkspace } from "@/lib/db/hooks";
import { useRouteParams } from "@/lib/utils/route-params";

export default function AnalysisDetailPage() {
  const { id, analysisId: routeAnalysisId } = useRouteParams<{ id: string; analysisId: string }>();
  const workspaceId = id === "_" ? undefined : id;
  const analysisId = routeAnalysisId === "_" ? undefined : routeAnalysisId;
  const router = useRouter();
  const pick = useLocalePick();
  const { toast } = useToast();
  const workspace = useWorkspace(workspaceId);
  const record = useArticleAnalysis(analysisId);
  const analysis = record?.workspaceId === workspaceId ? record : null;
  const source = useSource(analysis?.sourceId);
  const [regenOpen, setRegenOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const listHref = workspaceId ? `/w/${workspaceId}/analysis` : "/workspaces";
  const title = pick("Makale analizi", "Article analysis");
  const hasContent = Boolean(analysis?.brief || analysis?.payload);
  const sourceInWorkspace = source && source.workspaceId === workspaceId ? source : null;

  async function handleExport(): Promise<void> {
    if (!analysis || !hasContent || exporting) return;
    setExporting(true);
    try {
      await exportAnalysisAsPdf(analysis, { exportedAt: Date.now() });
    } catch (err) {
      toast({
        variant: "warn",
        title: pick("PDF oluşturulamadı", "Could not create PDF"),
        ...(err instanceof Error && err.message ? { description: err.message } : {}),
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <AppShell workspaceId={workspaceId} title={analysis?.title ?? title}
      breadcrumb={workspace && analysis ? [pick(workspace.name, workspace.nameEn ?? workspace.name), title, analysis.title] : [title]}>
      <div className="@container mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 lg:px-9 lg:py-7">
        <Link href={listHref} className="mb-3 inline-flex min-h-8 items-center gap-1 rounded-md text-sm font-medium text-ink-3 hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <ChevronLeft className="size-4" aria-hidden />{pick("Tüm analizler", "All analyses")}
        </Link>
        {record === undefined || workspace === undefined ? <Skeleton height={185} /> : !analysis || !workspace ? (
          <h1 className="rounded-2xl border border-rule bg-paper-2 p-5 text-xl text-ink">{pick("Analiz bulunamadı.", "Analysis not found.")}</h1>
        ) : (
          <>
            <header className="mb-5 flex flex-col gap-4 rounded-3xl border border-accent-soft bg-paper-2 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_74%)] p-4 sm:p-6 @3xl:flex-row @3xl:items-end @3xl:justify-between">
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                  <AnalysisStatusBadge status={analysis.status} />
                  <span>{analysis.targetLang === "tr" ? pick("Türkçe", "Turkish") : pick("İngilizce", "English")}</span>
                  {analysis.usage.costUsd && analysis.usage.costUsd > 0 ? (
                    <span className="tabular-nums">{pick("Yaklaşık maliyet", "Estimated cost")} <span className="font-medium text-ink">~{analysis.usage.costUsd.toFixed(3)} USD</span></span>
                  ) : null}
                </div>
                <h1 className="font-serif text-[clamp(1.75rem,4vw,2.8rem)] leading-[1.13] tracking-tight text-ink [overflow-wrap:anywhere]">{analysis.title}</h1>
                {sourceInWorkspace ? (
                  <Link href={`/w/${workspaceId}/read/${sourceInWorkspace.id}`}
                    className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded font-medium text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                    {pick("Makaleyi aç", "Open source")}<ArrowUpRight className="size-4" aria-hidden />
                  </Link>
                ) : source === null ? (
                  <p className="mt-2 text-xs text-ink-3">{pick("Kaynak çalışma alanında bulunamadı.", "The source is no longer in this workspace.")}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2 @3xl:max-w-[42%] @3xl:justify-end">
                {hasContent && analysis.status !== "generating" ? (
                  <Button variant="ghost" size="sm" className="border-accent-soft bg-accent-wash text-accent-ink shadow-none" onClick={handleExport} disabled={exporting}>
                    {exporting ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden /> : <FileDown className="size-4" aria-hidden />}
                    {pick("PDF olarak dışa aktar", "Export PDF")}
                  </Button>
                ) : null}
                {analysis.status !== "generating" && sourceInWorkspace?.ingestStatus === "ready" ? (
                  <Button variant="ghost" size="sm" className="shadow-none" onClick={() => setRegenOpen(true)}>
                    <RefreshCw className="size-4" aria-hidden />{analysis.status === "error" ? pick("Yeniden dene", "Try again") : pick("Yeniden üret", "Regenerate")}
                  </Button>
                ) : null}
                <Button variant="ghost" size="icon-sm" className="shadow-none hover:text-err" aria-label={pick("Analizi sil", "Delete analysis")} onClick={() => setConfirmOpen(true)}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            </header>
            {analysis.status === "generating" ? (
              <p role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-accent-soft bg-accent-wash px-4 py-3 text-sm text-accent-ink">
                <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />
                {pick("Analiz hazırlanıyor. Tamamlanan bölümler kaydedildikçe burada görünür.", "Analysis in progress. Completed sections appear here as they’re saved.")}
              </p>
            ) : analysis.status === "error" ? (
              <div className="mb-4 rounded-xl border border-err/35 bg-err/10 px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]" role="status">
                <p className="font-semibold">{pick("Analiz tamamlanamadı.", "Analysis could not be completed.")}</p>
                {analysis.errorMessage ? <p className="mt-1">{analysis.errorMessage}</p> : null}
              </div>
            ) : null}
            {analysis.brief ? <ArticleBriefView key={analysis.id} analysis={analysis} /> : hasContent ? (
              <AnalysisDetailView analysis={analysis} />
            ) : analysis.status === "generating" ? <Skeleton height={200} /> : analysis.status !== "error" ? (
              <p className="rounded-xl border border-rule bg-paper-2 p-4 text-sm text-ink-3">{pick("Bu analizde henüz içerik yok.", "This analysis has no content yet.")}</p>
            ) : null}
          </>
        )}
      </div>

      {analysis && sourceInWorkspace && workspaceId ? (
        <AnalysisGenerateModal open={regenOpen} onClose={() => setRegenOpen(false)} workspaceId={workspaceId}
          sourceId={sourceInWorkspace.id} initialLanguage={analysis.targetLang}
          onGenerated={(newId) => {
            setRegenOpen(false);
            router.push(`/w/${workspaceId}/analysis/${newId}`);
          }} />
      ) : null}
      {analysis ? (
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
            router.push(listHref);
          }} />
      ) : null}
    </AppShell>
  );
}
