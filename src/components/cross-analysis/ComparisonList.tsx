"use client";

import { GitCompareArrows } from "lucide-react";
import { useLocale } from "next-intl";
import Link from "next/link";
import { AnalysisStatusBadge } from "@/components/article-analysis/AnalysisStatusBadge";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { CrossAnalysisRecord } from "@/lib/cross-analysis/types";
import { ComparisonActions } from "./ComparisonActions";
import { comparisonHref } from "./labels";

type Props = {
  comparisons: CrossAnalysisRecord[];
  canCompare: boolean;
  onCompare: () => void;
};

export function ComparisonList({ comparisons, canCompare, onCompare }: Props) {
  const pick = useLocalePick();
  const locale = useLocale();
  if (!canCompare && comparisons.length === 0) return null;
  return (
    <section aria-labelledby="comparison-library" className="mt-6">
      <h2 id="comparison-library" className="mb-3 font-serif text-xl text-ink">{pick("Karşılaştırmalar", "Comparisons")}</h2>
      {comparisons.length ? (
        <ul className="grid gap-3 @2xl:grid-cols-2">
          {comparisons.map((comparison) => {
            const date = new Date(comparison.createdAt);
            return (
              <li key={comparison.id} className="flex min-w-0 items-start gap-2 rounded-2xl border border-rule bg-paper-2 p-3.5 sm:p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-ink-3">
                    <AnalysisStatusBadge status={comparison.status} />
                    <time dateTime={date.toISOString()}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date)}</time>
                  </div>
                  <h3 className="mt-2 font-serif text-lg leading-snug text-ink [overflow-wrap:anywhere]">
                    <Link href={comparisonHref(comparison.workspaceId, comparison.id)}
                      className="rounded underline-offset-4 hover:text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      {comparison.title}
                    </Link>
                  </h3>
                  <p className="mt-1.5 line-clamp-2 text-sm leading-5 text-ink-3 [overflow-wrap:anywhere]">
                    {comparison.papers.map((paper) => paper.title).join(" · ")}
                  </p>
                </div>
                <ComparisonActions comparison={comparison} />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rule bg-paper-2 p-4">
          <p className="text-sm text-ink-3">
            {pick("Henüz karşılaştırma yok. Makalelerin nerede birleşip nerede ayrıldığını görmek için bir tane başlat.",
              "No comparisons yet. Start one to see where your papers agree and where they differ.")}
          </p>
          <Button variant="ghost" size="sm" className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none" onClick={onCompare}>
            <GitCompareArrows className="size-4" aria-hidden />{pick("Karşılaştır", "Compare")}
          </Button>
        </div>
      )}
    </section>
  );
}
