"use client";

import { BookOpen, Loader2, MoveHorizontal, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { createNote } from "@/lib/db/notes";
import type { SearchResultItem } from "@/lib/research/search/types";
import type { SynthesisResult } from "@/lib/research/synthesis";
import { cn } from "@/lib/utils/cn";
import { sourceHost } from "./ResearchResults";

type ComparisonInput = { sources: SearchResultItem[]; query: string };
export type ComparisonState =
  | { kind: "idle" }
  | (ComparisonInput & { kind: "loading" })
  | (ComparisonInput & { kind: "error"; message: string })
  | (ComparisonInput & { kind: "ready"; result: SynthesisResult });

type Props = {
  state: ComparisonState;
  workspaceId: string;
  onRetry: (sources: SearchResultItem[]) => void;
  onCancel: () => void;
};

export function ResearchComparison({ state, workspaceId, onRetry, onCancel }: Props) {
  const pick = useLocalePick();
  const heading = useRef<HTMLHeadingElement>(null);
  const kind = state.kind;
  useEffect(() => {
    if (kind === "loading") heading.current?.focus();
  }, [kind]);
  if (state.kind === "idle") return null;

  return (
    <section aria-labelledby="research-comparison-title" className="mt-5 min-w-0 overflow-hidden rounded-2xl border border-accent-soft bg-paper-2">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-rule px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} id="research-comparison-title" className="flex items-center gap-2 font-serif text-xl text-ink focus:outline-none">
            <Sparkles className="size-4 shrink-0 text-accent-ink" aria-hidden />{pick("Kaynak karşılaştırması", "Source comparison")}
          </h2>
          <p className="mt-1 text-xs text-ink-3 [overflow-wrap:anywhere]">
            {pick(`${state.sources.length} kaynak · Arama sonucu başlıkları ve özetleri`, `${state.sources.length} sources · Search result titles and snippets`)}
          </p>
        </div>
        {state.kind === "loading" ? (
          <Button size="sm" variant="ghost" onClick={onCancel}>{pick("Karşılaştırmayı iptal et", "Cancel comparison")}</Button>
        ) : (
          <a href="#research-results" className="rounded text-xs font-medium text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">{pick("Arama sonuçlarına dön", "Back to results")}</a>
        )}
      </header>
      {state.kind === "loading" ? (
        <p className="flex items-center gap-2 p-4 text-sm text-ink-3" role="status">
          <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />{pick("Karşılaştırma hazırlanıyor…", "Preparing comparison…")}
        </p>
      ) : state.kind === "error" ? (
        <div className="p-4">
          <p className="text-sm text-ink-3 [overflow-wrap:anywhere]" role="alert">{state.message}</p>
          <Button variant="ghost" className="mt-2" size="sm" onClick={() => onRetry(state.sources)}>{pick("Yeniden dene", "Try again")}</Button>
        </div>
      ) : <ComparisonReport state={state} workspaceId={workspaceId} />}
    </section>
  );
}

function ComparisonReport({
  state, workspaceId,
}: {
  state: Extract<ComparisonState, { kind: "ready" }>;
  workspaceId: string;
}) {
  const pick = useLocalePick();
  const [noteId, setNoteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const { result, sources, query } = state;
  const insight = pick(result.insight, result.insightEn);

  async function saveNote(): Promise<void> {
    if (saving || noteId) return;
    setSaving(true);
    setError(false);
    try {
      const title = pick(`Kaynak karşılaştırması · ${query}`, `Source comparison · ${query}`);
      const clean = (text: string) => text.replace(/\s+/g, " ").trim();
      const entries = sources.map((source, index) => [
        `## ${clean(source.title || sourceHost(source.url))}`,
        source.url,
        ...result.rows.map((row) => `- ${clean(pick(row.metric, row.metricEn))} — ${clean(row.values[index] ?? "—")}`),
      ].join("\n"));
      const content = [
        `# ${clean(title)}`, pick("Arama sonucu başlıkları ve özetlerine göre hazırlanmıştır.", "Based on search result titles and snippets."),
        insight, ...entries,
      ].join("\n\n");
      const note = await createNote({ workspaceId, title, content });
      setNoteId(note.id);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="border-b border-rule bg-accent-wash/40 px-4 py-3.5 sm:px-5">
        <p className="max-w-[76ch] text-sm leading-relaxed text-ink [overflow-wrap:anywhere]">{insight}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {noteId ? (
            <Link href={`/w/${workspaceId}/notes?id=${encodeURIComponent(noteId)}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-accent-soft bg-accent-wash px-2.5 text-xs font-semibold text-accent-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
              <BookOpen className="size-3.5" aria-hidden />{pick("Notu aç", "Open note")}
            </Link>
          ) : (
            <Button size="sm" variant="ghost" className="shadow-none" onClick={saveNote} disabled={saving}>
              <BookOpen className="size-3.5" aria-hidden />{saving ? pick("Kaydediliyor…", "Saving…") : pick("Not olarak kaydet", "Save as note")}
            </Button>
          )}
          {error ? <p role="alert" className="text-xs text-ink">{pick("Not kaydedilemedi.", "Could not save the note.")}</p> : null}
        </div>
      </div>
      <p className={cn("flex items-center gap-1.5 border-b border-rule bg-paper px-4 py-2 text-xs text-ink-3", sources.length < 5 && "@2xl:hidden")}>
        <MoveHorizontal className="size-3.5" aria-hidden />
        {pick("Diğer kaynakları görmek için tabloyu yana kaydır.", "Scroll sideways to see more sources.")}
      </p>
      <div className="overflow-x-auto rounded-b-2xl focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-accent"
        tabIndex={0} role="region" aria-label={pick("Yatay kaydırılabilir karşılaştırma tablosu", "Scrollable comparison table")}>
        <table className="w-full border-separate border-spacing-0 text-start text-sm">
          <caption className="sr-only">{pick("Kaynakların ölçütlere göre karşılaştırması", "Sources compared by criterion")}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 min-w-25 border-r border-b border-rule bg-paper-3 px-3 py-2.5 text-start text-xs font-semibold text-ink sm:min-w-32">
                {pick("Ölçüt", "Criterion")}
              </th>
              {sources.map((source) => (
                <th key={source.url} scope="col" className="min-w-38 border-b border-rule bg-paper-3 px-3 py-2.5 text-start align-top sm:min-w-44">
                  <a href={source.url} target="_blank" rel="noopener noreferrer"
                    className="rounded text-sm font-semibold text-accent-ink [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                    {source.title || sourceHost(source.url)}
                  </a>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row, index) => (
              <tr key={`${row.metric}-${index}`}>
                <th scope="row" className="sticky left-0 z-10 border-r border-b border-rule bg-paper-2 px-3 py-2.5 text-start align-top text-xs font-semibold text-ink [overflow-wrap:anywhere]">
                  {pick(row.metric, row.metricEn)}
                </th>
                {sources.map((source, column) => (
                  <td key={source.url} className="border-b border-rule bg-paper px-3 py-2.5 align-top text-sm text-ink-3 [overflow-wrap:anywhere]">
                    {row.values[column] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
