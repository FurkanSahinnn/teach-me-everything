"use client";

import { FileText, Loader2, Sparkles, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useLocalePick } from "@/i18n/IntlProvider";
import { findChatOption } from "@/lib/ai/model-options";
import { computeCostUsd } from "@/lib/ai/pricing";
import { useArticleAnalysisRunner } from "@/lib/ai/runners/article-analysis-runner";
import { ARTICLE_WINDOW_TOKENS } from "@/lib/article-analysis/token-budget";
import type { AnalysisTargetLang } from "@/lib/article-analysis/types";
import { listChunksBySource } from "@/lib/db/chunks";
import { useArticleAnalysis, useSources } from "@/lib/db/hooks";
import { ingestPdfForAnalysis, IngestPdfError, type IngestPdfHandle } from "@/lib/ingest/ingest-pdf-source";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";

type Props = {
  workspaceId: string;
  sourceId?: string;
  initialLanguage?: AnalysisTargetLang;
  open: boolean;
  onClose: () => void;
  onGenerated?: (analysisId: string) => void;
};

const PAPER_TYPES = new Set(["pdf", "arxiv", "docx"]);

function estimateCostUsd(tokenSum: number, extractModel: string, writerModel: string): number {
  const window = Math.min(tokenSum, ARTICLE_WINDOW_TOKENS);
  const groups = tokenSum > ARTICLE_WINDOW_TOKENS ? Math.ceil(tokenSum / 6000) : 0;
  const extract = groups ? computeCostUsd(extractModel, {
    input_tokens: tokenSum + groups * 300, output_tokens: groups * 650,
  }) : 0;
  const writer = computeCostUsd(writerModel, { input_tokens: window + groups * 700, output_tokens: 8000 });
  return extract + writer * 1.25;
}

export function AnalysisGenerateModal(props: Props) {
  return props.open ? <AnalysisGenerateSession key={`${props.workspaceId}:${props.sourceId ?? "library"}`} {...props} /> : null;
}

function AnalysisGenerateSession({ workspaceId, sourceId, initialLanguage, onClose, onGenerated }: Props) {
  const pick = useLocalePick();
  const locale = usePrefs((state) => state.locale);
  const responseLocale = usePrefs((state) => state.aiResponseLocale);
  const extractModel = usePrefs((state) => state.modelBindings.analysisExtract);
  const writerModel = usePrefs((state) => state.modelBindings.analysisSynthesize);
  const sources = useSources(workspaceId);
  const [selectedId, setSelectedId] = useState(sourceId ?? "");
  const [language, setLanguage] = useState<AnalysisTargetLang>(
    initialLanguage ?? (responseLocale === "tr" || responseLocale === "en" ? responseLocale : locale),
  );
  const [sizing, setSizing] = useState<{ sourceId: string; tokens: number } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const uploadRef = useRef<IngestPdfHandle | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { state, generate, cancel } = useArticleAnalysisRunner();
  const live = useArticleAnalysis(state.analysisId);
  const reported = useRef(false);
  const readyPapers = (sources ?? []).filter((source) => source.ingestStatus === "ready" && PAPER_TYPES.has(source.type));
  const chosen = sources?.find((source) => source.id === selectedId);
  const running = state.phase === "running";
  const busy = running || uploadProgress !== null;
  const canAnalyze = chosen?.ingestStatus === "ready" && !busy;
  const tokens = sizing?.sourceId === selectedId ? sizing.tokens : null;
  const usesArxivFullText = chosen?.type === "arxiv" && chosen.meta?.extractor === "arxiv-api";
  const extract = findChatOption(extractModel);
  const writer = findChatOption(writerModel);
  const estimate = tokens && !usesArxivFullText
    ? estimateCostUsd(tokens, extract?.modelId ?? extractModel, writer?.modelId ?? writerModel) : 0;

  useEffect(() => () => {
    uploadRef.current?.cancel();
    uploadRef.current = null;
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void listChunksBySource(selectedId).then((chunks) => {
      if (!cancelled) setSizing({ sourceId: selectedId, tokens: chunks.reduce((sum, chunk) => sum + (chunk.tokenCount ?? 0), 0) });
    }).catch(() => { if (!cancelled) setSizing(null); });
    return () => { cancelled = true; };
  }, [selectedId]);

  useEffect(() => {
    if (state.phase === "done" && state.analysisId && !reported.current) {
      reported.current = true;
      onGenerated?.(state.analysisId);
    }
  }, [state.phase, state.analysisId, onGenerated]);

  function close(): void {
    cancel();
    uploadRef.current?.cancel();
    uploadRef.current = null;
    onClose();
  }

  // Esc, the backdrop and the X must not silently end a run of several minutes.
  function requestClose(): void {
    if (busy) setConfirmStop(true);
    else close();
  }

  function upload(file: File): void {
    if (busy) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setUploadError(pick("Yalnızca PDF yükleyebilirsin.", "Choose a PDF file."));
      return;
    }
    setUploadError("");
    setUploadProgress(0);
    const handle = ingestPdfForAnalysis(file, workspaceId, ({ pct }) => {
      if (uploadRef.current) setUploadProgress(pct);
    });
    uploadRef.current = handle;
    void handle.promise.then((result) => {
      if (uploadRef.current !== handle) return;
      setSelectedId(result.sourceId);
    }, (error) => {
      if (uploadRef.current !== handle) return;
      setUploadError(error instanceof IngestPdfError && error.code === "no_text"
        ? pick("PDF’ten metin çıkarılamadı. Metin seçilebilen bir dosya dene.", "No text could be extracted. Try a PDF with selectable text.")
        : pick("PDF işlenemedi. Başka bir dosya dene.", "Could not process the PDF. Try another file."));
    }).finally(() => {
      if (uploadRef.current !== handle) return;
      uploadRef.current = null;
      setUploadProgress(null);
    });
  }

  const stage = state.progress;
  const progressLabel = stage?.stage === "map" && stage.total
    ? pick(`Bölümler özetleniyor · ${(stage.index ?? 0) + 1} / ${stage.total}`, `Summarizing sections · ${(stage.index ?? 0) + 1} / ${stage.total}`)
    : stage?.stage === "expand" ? pick("Ayrıntılar tamamlanıyor…", "Adding detail…")
    : stage?.stage === "synthesize" ? pick("Analiz yazılıyor…", "Writing the analysis…")
    : stage?.stage === "done" ? pick("Analiz kaydediliyor…", "Saving analysis…")
    : pick("Makale hazırlanıyor…", "Preparing the paper…");
  const priorError = state.phase === "error" ? state.error : undefined;

  return (
    <Modal open onClose={requestClose} size="lg" title={pick("Makale analizi", "Article analysis")}
      description={pick("Çalışma alanından bir makale seç veya yeni bir PDF yükle.", "Choose a saved paper or upload a new PDF.")}
      footer={confirmStop && busy ? (
        <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-ink">{pick("Süren işlem durdurulsun mu?", "Stop the running job?")}</span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirmStop(false)}>{pick("Devam et", "Keep running")}</Button>
            <Button variant="danger" size="sm" onClick={close}>{pick("Durdur ve kapat", "Stop and close")}</Button>
          </div>
        </div>
      ) : <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={close}>{busy ? pick("İptal et", "Cancel") : pick("Kapat", "Close")}</Button>
        <Button variant="ghost" size="sm" className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none" disabled={!canAnalyze}
          onClick={() => {
            if (chosen && canAnalyze) void generate({ workspaceId, sourceId: chosen.id, title: pick(chosen.title, chosen.titleEn ?? chosen.title), targetLang: language });
          }}>
          {running ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
          {running ? pick("Analiz ediliyor…", "Analyzing…") : pick("Analiz et", "Analyze")}
        </Button>
      </div>}>
      <div className="space-y-4">
        {sourceId ? (
          <div className="flex items-start gap-2 rounded-xl border border-rule bg-paper-2 p-3 text-sm text-ink">
            <FileText className="size-4 shrink-0 text-accent-ink" aria-hidden />
            {chosen ? pick(chosen.title, chosen.titleEn ?? chosen.title) : pick("Kaynak çalışma alanında bulunamadı.", "The source is unavailable in this workspace.")}
          </div>
        ) : (
          <div className="space-y-3">
            {readyPapers.length ? (
              <label className="block space-y-1.5 text-sm font-semibold text-ink">
                <span>{pick("Kayıtlı kaynak", "Saved source")}</span>
                <select value={selectedId} disabled={busy}
                  onChange={(event) => { setSelectedId(event.target.value); setUploadError(""); }}
                  className="block min-h-10 w-full rounded-xl border border-rule-strong bg-paper-2 px-2.5 text-sm font-normal text-ink focus-visible:outline-2 focus-visible:outline-accent">
                  <option value="">{pick("Bir makale seç", "Choose a paper")}</option>
                  {readyPapers.map((source) => (
                    <option key={source.id} value={source.id}>{pick(source.title, source.titleEn ?? source.title)}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <div onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const file = event.dataTransfer.files[0];
                if (file) upload(file);
              }}>
              <Button variant="ghost" size="sm"
                className="min-h-12 w-full justify-start border-dashed bg-paper-2 text-ink shadow-none"
                disabled={busy} onClick={() => fileRef.current?.click()}>
                <Upload className="size-4 text-accent-ink" aria-hidden />
                {pick("PDF yükle veya buraya bırak", "Upload a PDF or drop it here")}
              </Button>
              <input ref={fileRef} type="file" accept=".pdf,application/pdf" className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) upload(file);
                  event.target.value = "";
                }} />
            </div>
            {uploadProgress !== null ? (
              <div className="rounded-xl border border-rule bg-paper-2 p-3 text-xs text-ink-3">
                <p className="mb-2">{pick("PDF hazırlanıyor", "Preparing PDF")} · {uploadProgress}%</p>
                <progress max={100} value={uploadProgress} className="study-progress" aria-label={pick("PDF yükleme durumu", "PDF upload progress")} />
              </div>
            ) : null}
            {uploadError ? <p role="alert" className="rounded-xl border border-err/35 bg-err/10 px-3 py-2 text-sm text-ink">{uploadError}</p> : null}
          </div>
        )}
        <fieldset className="flex flex-wrap items-center gap-2" disabled={running}>
          <legend className="mb-1.5 text-sm font-semibold text-ink">{pick("Çıktı dili", "Output language")}</legend>
          {(["tr", "en"] as const).map((value) => (
            <label key={value} className={cn(
              "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm focus-within:outline-2 focus-within:outline-accent",
              language === value ? "border-accent-soft bg-accent-wash text-accent-ink" : "border-rule bg-paper-2 text-ink-3",
            )}>
              <input type="radio" name="article-analysis-language" checked={language === value}
                className="accent-accent" onChange={() => setLanguage(value)} />
              {value === "tr" ? pick("Türkçe", "Turkish") : pick("İngilizce", "English")}
            </label>
          ))}
        </fieldset>
        <details className="rounded-xl border border-rule bg-paper-2 text-sm text-ink-3">
          <summary className="cursor-pointer rounded-xl px-3 py-2 font-medium text-ink focus-visible:outline-2 focus-visible:outline-accent">
            {pick("Modeller ve maliyet", "Models and cost")}
          </summary>
          <div className="space-y-2 border-t border-rule px-3 py-2.5 text-xs">
            <p className="[overflow-wrap:anywhere]">{pick("Analizi yazar", "Writes the analysis")} · {writer?.label ?? writerModel}</p>
            <p className="[overflow-wrap:anywhere]">{pick("Uzun makalelerde bölümleri özetler", "Summarizes sections of long papers")} · {extract?.label ?? extractModel}</p>
            {estimate > 0 ? <p>{pick("Tahmini maliyet", "Estimated cost")} · ~{estimate.toFixed(3)} USD</p> : null}
            <Link href="/settings/models" className="inline-block rounded font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">
              {pick("Model ayarları", "Model settings")}
            </Link>
          </div>
        </details>
        {running ? (
          <div className="rounded-xl border border-accent-soft bg-accent-wash p-3">
            <p role="status" className="flex items-center gap-2 text-sm font-semibold text-accent-ink">
              <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />{progressLabel}
            </p>
            {live?.brief || state.streamText ? (
              <div className="mt-3 max-h-52 space-y-3 overflow-y-auto rounded-lg bg-paper p-3 text-sm text-ink [overflow-wrap:anywhere]">
                {live?.brief ? <>
                  <p className="font-serif text-lg leading-snug">{live.brief.thesis.text}</p>
                  {live.brief.sections.map((section) => <section key={section.id} className="border-t border-rule pt-2">
                    <h3 className="font-semibold">{section.title}</h3>
                    {section.blocks.map((block) => <p key={block.id} className="mt-1 text-ink-3">{block.text}</p>)}
                  </section>)}
                </> : null}
                {state.streamText ? <p className="text-ink-3">{state.streamText}</p> : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {priorError ? <p role="alert" className="rounded-xl border border-err/35 bg-err/10 px-3 py-2 text-sm text-ink [overflow-wrap:anywhere]">{priorError}</p> : null}
      </div>
    </Modal>
  );
}
