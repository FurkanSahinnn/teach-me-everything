"use client";

import { GitCompareArrows } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useLocalePick } from "@/i18n/IntlProvider";
import { resolvePresetEndpoint } from "@/lib/ai/anthropic-credential";
import { findChatOption } from "@/lib/ai/model-options";
import { useCrossAnalysisRunner } from "@/lib/ai/runners/cross-analysis-runner";
import type { AnalysisTargetLang, ArticleAnalysisRecord } from "@/lib/article-analysis/types";
import { estimateComparisonCostUsd } from "@/lib/cross-analysis/estimate";
import { MAX_COMPARE_PAPERS, MIN_COMPARE_PAPERS } from "@/lib/cross-analysis/types";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";
import { RunProgress } from "./RunProgress";

type Props = {
  workspaceId: string;
  // Finished analyses only.
  analyses: ArticleAnalysisRecord[];
  initialIds?: string[];
  onClose: () => void;
  onCreated: (comparisonId: string) => void;
};

const short = (title: string): string => (title.length > 40 ? `${title.slice(0, 39)}…` : title);

function comparisonTitle(titles: string[]): string {
  const [first = "", second = "", ...rest] = titles;
  return `${short(first)} ↔ ${short(second)}${rest.length ? ` +${rest.length}` : ""}`;
}

/** Mount only while open: each opening starts with a fresh selection. */
export function CompareSetupDialog({ workspaceId, analyses, initialIds, onClose, onCreated }: Props) {
  const pick = useLocalePick();
  const locale = usePrefs((state) => state.locale);
  const responseLocale = usePrefs((state) => state.aiResponseLocale);
  const contradictionModel = usePrefs((state) => state.modelBindings.analysisCritique);
  const synthesisModel = usePrefs((state) => state.modelBindings.analysisSynthesize);
  const [selected, setSelected] = useState<string[]>(() => {
    const ids = initialIds ?? (analyses.length === MIN_COMPARE_PAPERS ? analyses.map((a) => a.id) : []);
    return ids.filter((id) => analyses.some((a) => a.id === id)).slice(0, MAX_COMPARE_PAPERS);
  });
  const [language, setLanguage] = useState<AnalysisTargetLang>(
    responseLocale === "tr" || responseLocale === "en" ? responseLocale : locale,
  );
  const [confirmStop, setConfirmStop] = useState(false);
  const { state, start, cancel } = useCrossAnalysisRunner();
  const reported = useRef(false);
  const running = state.phase === "running";

  useEffect(() => {
    if (state.phase === "done" && state.comparisonId && !reported.current) {
      reported.current = true;
      onCreated(state.comparisonId);
    }
  }, [state.phase, state.comparisonId, onCreated]);

  const chosen = selected.flatMap((id) => analyses.find((a) => a.id === id) ?? []);
  const enough = chosen.length >= MIN_COMPARE_PAPERS;
  const options = [findChatOption(contradictionModel), findChatOption(synthesisModel)];
  const estimate = enough
    ? estimateComparisonCostUsd(
        chosen.flatMap((a) => a.payload ?? []),
        chosen.map((a) => a.title),
        {
          contradiction: options[0]?.modelId ?? contradictionModel,
          synthesis: options[1]?.modelId ?? synthesisModel,
        },
      )
    : 0;
  const freeOfCharge = options.every((option) => option && resolvePresetEndpoint(option.presetId).keyless);

  function close(): void {
    cancel();
    onClose();
  }

  // Esc, the backdrop and the X must not silently end a paid run.
  function requestClose(): void {
    if (running) setConfirmStop(true);
    else close();
  }

  return (
    <Modal open onClose={requestClose} size="lg" title={pick("Makaleleri karşılaştır", "Compare papers")}
      description={pick(
        `Analizi tamamlanmış ${MIN_COMPARE_PAPERS}–${MAX_COMPARE_PAPERS} makale seç. PDF’ler yeniden okunmaz, kayıtlı analizler kullanılır.`,
        `Choose ${MIN_COMPARE_PAPERS}–${MAX_COMPARE_PAPERS} analyzed papers. The PDFs are not read again; the saved analyses are used.`,
      )}
      footer={confirmStop && running ? (
        <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-ink">{pick("Durdurulsun mu? Biten bölümler taslak olarak kalır.", "Stop it? Finished parts are kept as a draft.")}</span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirmStop(false)}>{pick("Devam et", "Keep running")}</Button>
            <Button variant="danger" size="sm" onClick={close}>{pick("Durdur ve kapat", "Stop and close")}</Button>
          </div>
        </div>
      ) : (
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={close}>{running ? pick("İptal et", "Cancel") : pick("Kapat", "Close")}</Button>
          <Button variant="ghost" size="sm" className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none"
            disabled={!enough || running}
            onClick={() => {
              void start({
                workspaceId,
                analysisIds: chosen.map((a) => a.id),
                papers: chosen.map((a) => ({ analysisId: a.id, sourceId: a.sourceId, title: a.title })),
                title: comparisonTitle(chosen.map((a) => a.title)),
                targetLang: language,
              });
            }}>
            <GitCompareArrows className="size-4" aria-hidden />{pick("Karşılaştır", "Compare")}
          </Button>
        </div>
      )}>
      <div className="space-y-4">
        <fieldset disabled={running} className="space-y-1.5">
          <legend className="mb-1.5 text-sm font-semibold text-ink">
            {pick("Makaleler", "Papers")} <span className="font-normal text-ink-3">{chosen.length} / {MAX_COMPARE_PAPERS}</span>
          </legend>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {analyses.map((analysis) => {
              const checked = selected.includes(analysis.id);
              return (
                <div key={analysis.id} className={cn("flex items-center gap-2 rounded-lg border px-3", checked ? "border-accent-soft bg-accent-wash" : "border-rule bg-paper-2")}>
                  <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 text-sm text-ink [overflow-wrap:anywhere]">
                    <input type="checkbox" className="shrink-0 accent-accent" checked={checked}
                      disabled={!checked && chosen.length >= MAX_COMPARE_PAPERS}
                      onChange={() => setSelected((ids) => checked ? ids.filter((id) => id !== analysis.id) : [...ids, analysis.id])} />
                    {analysis.title}
                  </label>
                  {analysis.status === "draft" ? <span className="shrink-0 text-xs text-ink-3">{pick("Taslak analiz", "Draft analysis")}</span> : null}
                </div>
              );
            })}
          </div>
        </fieldset>
        <fieldset className="flex flex-wrap items-center gap-2" disabled={running}>
          <legend className="mb-1.5 text-sm font-semibold text-ink">{pick("Çıktı dili", "Output language")}</legend>
          {(["tr", "en"] as const).map((value) => (
            <label key={value} className={cn(
              "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm focus-within:outline-2 focus-within:outline-accent",
              language === value ? "border-accent-soft bg-accent-wash text-accent-ink" : "border-rule bg-paper-2 text-ink-3",
            )}>
              <input type="radio" name="comparison-language" checked={language === value} className="accent-accent" onChange={() => setLanguage(value)} />
              {value === "tr" ? pick("Türkçe", "Turkish") : pick("İngilizce", "English")}
            </label>
          ))}
        </fieldset>
        <div className="space-y-1 rounded-xl border border-rule bg-paper-2 px-3 py-2.5 text-xs text-ink-3 [overflow-wrap:anywhere]">
          <p>{pick("Çelişkileri arayan model", "Finds contradictions")} · {options[0]?.label ?? contradictionModel}</p>
          <p>{pick("Genel özeti yazan model", "Writes the summary")} · {options[1]?.label ?? synthesisModel}</p>
          {enough ? (
            <p className="font-medium text-ink">
              {estimate > 0 ? `${pick("Tahmini maliyet", "Estimated cost")} · ~${estimate.toFixed(3)} USD`
                : freeOfCharge ? pick("Bu modeller için kullanım başına ücret hesaplanmıyor.", "No per-use price applies to these models.")
                : pick("Bu modelin fiyatı bilinmiyor; sağlayıcın ücret alabilir.", "The price of this model is unknown; your provider may charge for it.")}
            </p>
          ) : null}
          <Link href="/settings/models" className="inline-block rounded font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">
            {pick("Model ayarları", "Model settings")}
          </Link>
        </div>
        {running ? <RunProgress state={state} /> : null}
        {state.phase === "error" ? (
          <p role="alert" className="rounded-xl border border-err/35 bg-err/10 px-3 py-2 text-sm text-ink [overflow-wrap:anywhere]">{state.error}</p>
        ) : null}
      </div>
    </Modal>
  );
}
