"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { CrossAnalysisError, runCrossAnalysis } from "@/lib/ai/cross-analysis";
import {
  CROSS_STAGES,
  type AnalysisTargetLang,
  type AnalysisUsage,
  type ComparedPaper,
  type CrossAnalysisModelSnapshot,
  type CrossAnalysisRecord,
  type CrossStage,
} from "@/lib/cross-analysis/types";
import {
  createCrossAnalysis,
  deleteCrossAnalysis,
  setCrossAnalysisStatus,
  updateCrossAnalysis,
} from "@/lib/db/cross-analyses";
import { usePrefs } from "@/stores/prefs";

export type CrossPartState = "waiting" | "done" | "failed";

export type CrossRunState = {
  phase: "idle" | "running" | "done" | "error";
  comparisonId?: string | undefined;
  // The table is built before any model is called.
  tableReady?: boolean | undefined;
  parts?: Partial<Record<CrossStage, CrossPartState>> | undefined;
  error?: string | undefined;
};

export type StartComparisonInput = {
  workspaceId: string;
  analysisIds: string[];
  papers: ComparedPaper[];
  title: string;
  targetLang: AnalysisTargetLang;
};

function addUsage(a: AnalysisUsage, b: AnalysisUsage): AnalysisUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: (a.cacheReadTokens ?? 0) + (b.cacheReadTokens ?? 0),
    cacheCreationTokens: (a.cacheCreationTokens ?? 0) + (b.cacheCreationTokens ?? 0),
    costUsd: (a.costUsd ?? 0) + (b.costUsd ?? 0),
  };
}

function currentModels(): CrossAnalysisModelSnapshot {
  const bindings = usePrefs.getState().modelBindings;
  return { contradiction: bindings.analysisCritique, synthesis: bindings.analysisSynthesize };
}

export function useCrossAnalysisRunner() {
  const pick = useLocalePick();
  const [state, setState] = useState<CrossRunState>({ phase: "idle" });
  const abortRef = useRef<AbortController | null>(null);

  // Same rule as the single-paper analysis: leaving the screen stops the run,
  // and whatever finished stays saved.
  useEffect(() => () => abortRef.current?.abort(), []);

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  const friendly = useCallback(
    (err: unknown): string => {
      const code = err instanceof CrossAnalysisError ? err.code : undefined;
      switch (code) {
        case "no_credential":
          return pick(
            "Seçili model için API anahtarı yok. Ayarlar → Sağlayıcılar'dan ekle.",
            "No API key for the selected model. Add one in Settings → Providers.",
          );
        case "unknown_model":
          return pick(
            "Seçili model artık kayıtlı değil. Ayarlar → Modeller'den değiştir.",
            "The selected model is no longer available. Change it in Settings → Models.",
          );
        case "missing_payload":
          return pick(
            "Seçilen makalelerden birinin analizi silinmiş veya tamamlanmamış.",
            "One of the chosen papers no longer has a finished analysis.",
          );
        case "aborted":
          return pick("Karşılaştırma durduruldu.", "Comparison stopped.");
        default:
          return err instanceof Error && err.message
            ? err.message
            : pick("Karşılaştırma yapılamadı.", "Could not run the comparison.");
      }
    },
    [pick],
  );

  const run = useCallback(
    async (record: CrossAnalysisRecord, previous: CrossAnalysisRecord | null, controller: AbortController) => {
      const resume = previous?.payload;
      const before = previous?.usage;
      const total = (usage: AnalysisUsage): AnalysisUsage => (before ? addUsage(before, usage) : usage);
      const wanted: readonly CrossStage[] = resume ? (resume.missing ?? []) : CROSS_STAGES;
      let saved = false;
      setState({
        phase: "running",
        comparisonId: record.id,
        parts: Object.fromEntries(wanted.map((part) => [part, "waiting"])),
      });
      try {
        const result = await runCrossAnalysis({
          workspaceId: record.workspaceId,
          analysisIds: record.analysisIds,
          targetLang: record.targetLang,
          models: {
            critique: record.modelSnapshot.contradiction,
            synthesize: record.modelSnapshot.synthesis,
          },
          signal: controller.signal,
          ...(resume ? { resume } : {}),
          onDraft: async (draft) => {
            await updateCrossAnalysis(record.id, { payload: draft.payload, usage: total(draft.usage) });
            saved = true;
          },
          onStage: (ev) => {
            if (ev.stage === "compare") setState((s) => ({ ...s, tableReady: true }));
            if (ev.stage === "part") {
              setState((s) => ({ ...s, parts: { ...s.parts, [ev.part]: ev.ok ? "done" : "failed" } }));
            }
          },
        });
        await setCrossAnalysisStatus(record.id, result.status, {
          payload: result.payload,
          papers: result.papers,
          usage: total(result.usage),
          fallbackReason: result.fallbackReason ?? null,
          errorMessage: null,
        });
        setState((s) => ({ ...s, phase: "done" }));
      } catch (err) {
        const message = friendly(controller.signal.aborted ? new CrossAnalysisError("aborted", "") : err);
        try {
          if (saved) {
            await setCrossAnalysisStatus(record.id, "draft", { fallbackReason: message });
          } else if (previous) {
            await updateCrossAnalysis(record.id, {
              status: previous.status,
              modelSnapshot: previous.modelSnapshot,
              fallbackReason: previous.fallbackReason ?? null,
              errorMessage: previous.errorMessage ?? null,
            });
          } else {
            // Nothing was sent to a model, so an empty entry would only be clutter.
            await deleteCrossAnalysis(record.id);
          }
        } catch (dbError) {
          // The run's own error matters more; a row left "generating" is recovered at next start.
          console.warn("Comparison state could not be saved", dbError);
        }
        setState((s) => ({ ...s, phase: "error", error: message }));
      } finally {
        abortRef.current = null;
      }
    },
    [friendly],
  );

  const start = useCallback(
    async (input: StartComparisonInput): Promise<void> => {
      if (abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      let record: CrossAnalysisRecord;
      try {
        record = await createCrossAnalysis({ ...input, modelSnapshot: currentModels() });
      } catch (err) {
        abortRef.current = null;
        setState({ phase: "error", error: friendly(err) });
        return;
      }
      await run(record, null, controller);
    },
    [friendly, run],
  );

  const retry = useCallback(
    async (previous: CrossAnalysisRecord): Promise<void> => {
      if (abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      const models = currentModels();
      // Parts that are kept were written by the earlier models.
      const redo = previous.payload ? (previous.payload.missing ?? []) : CROSS_STAGES;
      const modelSnapshot = {
        contradiction: redo.includes("contradictions") ? models.contradiction : previous.modelSnapshot.contradiction,
        synthesis: redo.includes("synthesis") ? models.synthesis : previous.modelSnapshot.synthesis,
      };
      try {
        await updateCrossAnalysis(previous.id, { status: "generating", modelSnapshot });
      } catch (err) {
        abortRef.current = null;
        setState({ phase: "error", error: friendly(err) });
        return;
      }
      await run({ ...previous, modelSnapshot }, previous, controller);
    },
    [friendly, run],
  );

  return { state, start, retry, cancel };
}
