"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { divergentRows } from "@/lib/cross-analysis/matrix";
import type { ComparisonMatrix } from "@/lib/cross-analysis/types";
import { FIELD_LABELS } from "./labels";

const STICKY = "sticky left-0 z-[1] w-32 min-w-32 border-r border-rule bg-paper-2 px-3 py-2.5 text-left align-top text-xs font-semibold text-ink";

export function ComparisonTable({ matrix }: { matrix: ComparisonMatrix }) {
  const pick = useLocalePick();
  const [showSame, setShowSame] = useState(false);
  const differing = divergentRows(matrix);
  const same = matrix.rows.filter((row) => row.uniform);
  // With nothing differing, hiding the identical rows would leave an empty table.
  const collapsible = differing.length > 0 && same.length > 0;
  const rows = !collapsible ? matrix.rows : showSame ? [...differing, ...same] : differing;

  if (!matrix.rows.length) {
    return <p className="text-sm text-ink-3">{pick("Bu analizlerde yan yana koyulacak bilgi yok.", "These analyses have nothing to put side by side.")}</p>;
  }
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-2xl border border-rule bg-paper-2 focus-visible:outline-2 focus-visible:outline-accent"
        role="region" tabIndex={0} aria-label={pick("Karşılaştırma tablosu", "Comparison table")}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-rule">
              <td className={STICKY} />
              {matrix.papers.map((paper) => (
                <th key={paper.analysisId} scope="col" className="min-w-56 px-3 py-2.5 text-left align-top font-serif text-base font-normal leading-snug text-ink [overflow-wrap:anywhere]">
                  {paper.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-rule-soft last:border-b-0">
                <th scope="row" className={STICKY}>{pick(...FIELD_LABELS[row.key])}</th>
                {matrix.papers.map((paper, i) => (
                  <td key={paper.analysisId} className={`min-w-56 px-3 py-2.5 align-top leading-5 [overflow-wrap:anywhere] ${row.uniform ? "text-ink-3" : "text-ink"}`}>
                    {row.values[i] ?? <span className="text-ink-3">{pick("Belirtilmemiş", "Not stated")}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {collapsible ? (
        <Button variant="ghost" size="sm" aria-expanded={showSame} onClick={() => setShowSame(!showSame)}>
          {showSame ? pick("Aynı olan satırları gizle", "Hide identical rows")
            : pick(`Hepsinde aynı olan satırları göster (${same.length})`, `Show identical rows (${same.length})`)}
        </Button>
      ) : null}
    </div>
  );
}
