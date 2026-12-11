import { Loader2 } from "lucide-react";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { AnalysisStatus } from "@/lib/article-analysis/types";
import { cn } from "@/lib/utils/cn";

export const ANALYSIS_STATUS_LABELS = {
  ready: ["Hazır", "Ready"],
  draft: ["Taslak", "Draft"],
  generating: ["Üretiliyor", "Generating"],
  error: ["Başarısız", "Failed"],
} as const satisfies Record<AnalysisStatus, readonly [string, string]>;

export function AnalysisStatusBadge({ status }: { status: AnalysisStatus }) {
  const pick = useLocalePick();
  const [tr, en] = ANALYSIS_STATUS_LABELS[status];
  return (
    <span className={cn(
      "inline-flex min-h-6 items-center gap-1.5 rounded-full border px-2 text-xs font-semibold",
      status === "ready" || status === "generating" ? "border-accent-soft bg-accent-wash text-accent-ink"
        : status === "draft" ? "border-warn/45 bg-warn/10 text-ink" : "border-err/40 bg-err/10 text-ink",
    )}>
      {status === "generating" ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden /> : null}
      {pick(tr, en)}
    </span>
  );
}
