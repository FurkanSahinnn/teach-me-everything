"use client";

import { Check, Loader2, TriangleAlert } from "lucide-react";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { CrossRunState } from "@/lib/ai/runners/cross-analysis-runner";
import { CROSS_STAGES } from "@/lib/cross-analysis/types";

export function RunProgress({ state }: { state: CrossRunState }) {
  const pick = useLocalePick();
  const text = {
    contradictions: {
      waiting: pick("Çelişkiler aranıyor…", "Looking for contradictions…"),
      done: pick("Çelişkiler hazır", "Contradictions ready"),
      failed: pick("Çelişkiler alınamadı", "Contradictions failed"),
    },
    synthesis: {
      waiting: pick("Genel özet yazılıyor…", "Writing the summary…"),
      done: pick("Genel özet hazır", "Summary ready"),
      failed: pick("Genel özet yazılamadı", "Summary failed"),
    },
  };
  return (
    <ul role="status" className="space-y-1.5 rounded-xl border border-accent-soft bg-accent-wash p-3 text-sm text-accent-ink">
      <li className="flex items-center gap-2">
        {state.tableReady ? <Check className="size-4 shrink-0" aria-hidden /> : <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />}
        {state.tableReady ? pick("Karşılaştırma tablosu hazır", "Comparison table ready") : pick("Analizler hazırlanıyor…", "Preparing the analyses…")}
      </li>
      {CROSS_STAGES.map((part) => {
        const status = state.parts?.[part];
        if (!status) return null;
        const Icon = status === "done" ? Check : status === "failed" ? TriangleAlert : Loader2;
        return (
          <li key={part} className="flex items-center gap-2">
            <Icon className={status === "waiting" ? "size-4 shrink-0 motion-safe:animate-spin" : "size-4 shrink-0"} aria-hidden />
            {text[part][status]}
          </li>
        );
      })}
    </ul>
  );
}
