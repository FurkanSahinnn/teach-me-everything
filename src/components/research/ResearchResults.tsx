"use client";

import { ArrowRight, ArrowUpRight, BookOpen, Check, Globe2, ListChecks, Loader2, Plus, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { SourceNextSteps } from "@/components/sources/SourceNextSteps";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { SearchResultItem } from "@/lib/research/search/types";
import { MAX_RESULTS, MIN_RESULTS } from "@/lib/research/synthesis";
import { cn } from "@/lib/utils/cn";

export type ImportProgress =
  | { kind: "queued" | "adding" }
  | { kind: "added"; sourceId: string }
  | { kind: "error"; message: string };

type ResultsProps = {
  query: string;
  provider: string | null;
  count: number;
  visible: SearchResultItem[];
  filter: string;
  onFilterChange: (filter: string) => void;
  selected: ReadonlySet<string>;
  onToggle: (url: string) => void;
  onToggleVisible: () => void;
  imports: Record<string, ImportProgress>;
  savedSource: (url: string) => string | undefined;
  workspaceId: string;
  importing: boolean;
  onAdd: (result: SearchResultItem) => void;
};

export function sourceHost(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

export function ResearchResults({
  query, provider, count, visible, filter, onFilterChange, selected, onToggle,
  onToggleVisible, imports, savedSource, workspaceId, importing, onAdd,
}: ResultsProps) {
  const pick = useLocalePick();
  const allVisibleSelected = visible.length > 0 && visible.every(({ url }) => selected.has(url));

  return (
    <section id="research-results" tabIndex={-1} aria-labelledby="research-results-title" className="min-w-0 rounded-2xl border border-rule bg-paper-2 focus:outline-none">
      <header className="border-b border-rule px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="research-results-title" className="font-serif text-xl text-ink">{pick("Arama sonuçları", "Search results")}</h2>
          <p className="text-xs text-ink-3" role="status">
            {visible.length === count ? pick(`${count} sonuç`, `${count} results`) : pick(`${visible.length} / ${count} sonuç`, `${visible.length} / ${count} results`)}
          </p>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-3">
          <span className="[overflow-wrap:anywhere]">“{query}”</span>
          {provider ? <span className="inline-flex items-center gap-1.5 text-xs"><Globe2 className="size-3.5" aria-hidden />{provider}</span> : null}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="flex min-w-0 flex-[1_1_12rem] items-center gap-2 rounded-lg border border-rule bg-paper px-2.5 focus-within:border-accent">
            <Search className="size-3.5 shrink-0 text-ink-3" aria-hidden />
            <input type="search" className="min-h-9 min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-3"
              value={filter} onChange={(event) => onFilterChange(event.target.value)}
              placeholder={pick("Sonuçlarda filtrele…", "Filter results…")} aria-label={pick("Sonuçlarda filtrele", "Filter results")} />
          </label>
          {visible.length ? (
            <Button variant="ghost" size="sm" className="shadow-none" onClick={onToggleVisible}>
              <ListChecks className="size-4" aria-hidden />
              {allVisibleSelected ? pick("Görünenlerin seçimini kaldır", "Deselect visible") : pick("Görünenleri seç", "Select visible")}
            </Button>
          ) : null}
        </div>
      </header>
      {selected.size > 0 ? (
        <div className="sticky top-0 z-10 flex justify-end border-b border-rule bg-paper-2 px-3 py-1.5 @3xl:hidden">
          <a href="#research-selection"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-accent-soft bg-accent-wash px-2.5 text-xs font-semibold text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            {pick(`${selected.size} kaynak seçili`, `${selected.size} sources selected`)}<ArrowRight className="size-3.5" aria-hidden />
          </a>
        </div>
      ) : null}
      {visible.length ? (
        <ul className="divide-y divide-rule overflow-hidden rounded-b-2xl">
          {visible.map((result) => {
            const progress = imports[result.url];
            const sourceId = savedSource(result.url) ?? (progress?.kind === "added" ? progress.sourceId : undefined);
            const inProgress = progress?.kind === "adding" || progress?.kind === "queued";
            const title = result.title || sourceHost(result.url);
            return (
              <li key={result.url} className={cn("flex min-w-0 items-start gap-2.5 px-3 py-3.5 sm:gap-3 sm:px-5", selected.has(result.url) && "bg-accent-wash/45")}>
                <label className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-paper-3">
                  <input type="checkbox" className="size-4 accent-accent focus-visible:outline-2 focus-visible:outline-accent"
                    aria-label={title} checked={selected.has(result.url)} onChange={() => onToggle(result.url)} />
                </label>
                <article className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-accent-ink">
                    <span className="[overflow-wrap:anywhere]">{sourceHost(result.url)}</span>
                    {result.age ? <span className="text-ink-3">{result.age}</span> : null}
                  </div>
                  <h3 className="mt-1 font-serif text-lg leading-tight text-ink [overflow-wrap:anywhere]">
                    <a href={result.url} target="_blank" rel="noreferrer noopener"
                      className="rounded-sm decoration-accent-soft underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      {title}<ArrowUpRight className="ml-1 inline size-3.5 text-accent-ink" aria-hidden />
                    </a>
                  </h3>
                  {result.description ? <p className="mt-1.5 line-clamp-3 text-sm leading-5.5 text-ink-3 [overflow-wrap:anywhere]">{result.description}</p> : null}
                  {progress?.kind === "error" && !sourceId ? (
                    <p className="mt-2 rounded-lg border border-err/35 bg-err/10 px-2 py-1.5 text-xs text-ink [overflow-wrap:anywhere]" role="alert">{progress.message}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {progress?.kind === "added" && !importing ? (
                      <SourceNextSteps workspaceId={workspaceId} sourceId={progress.sourceId} title={title} />
                    ) : sourceId ? (
                      <Link href={`/w/${workspaceId}/read/${sourceId}`} aria-label={pick(`Kaynağı aç · ${title}`, `Open source · ${title}`)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-accent-soft bg-accent-wash px-2.5 text-xs font-semibold text-accent-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                        <BookOpen className="size-3.5" aria-hidden />{pick("Kaynağı aç", "Open source")}
                      </Link>
                    ) : inProgress ? (
                      <span role="status" className="inline-flex min-h-8 items-center gap-1.5 text-xs text-ink-3">
                        <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden />
                        {progress.kind === "queued" ? pick("Sırada", "Queued") : pick("Ekleniyor…", "Adding…")}
                      </span>
                    ) : (
                      <Button variant="ghost" size="sm" className="shadow-none" disabled={importing} onClick={() => onAdd(result)}
                        aria-label={progress?.kind === "error" ? pick(`Yeniden dene · ${title}`, `Retry · ${title}`) : pick(`Kaynak ekle · ${title}`, `Add source · ${title}`)}>
                        <Plus className="size-3.5" aria-hidden />
                        {progress?.kind === "error" ? pick("Yeniden dene", "Retry") : pick("Kaynak ekle", "Add source")}
                      </Button>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="p-5 text-sm text-ink-3">
          {pick("Filtreye uyan sonuç yok.", "No results match your filter.")}
          <button type="button" className="ml-2 rounded font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => onFilterChange("")}>
            {pick("Filtreyi temizle", "Clear filter")}
          </button>
        </div>
      )}
    </section>
  );
}

type SelectionProps = {
  selected: SearchResultItem[];
  hiddenCount: number;
  addableCount: number;
  importing: boolean;
  comparing: boolean;
  onRemove: (url: string) => void;
  onClear: () => void;
  onAdd: () => void;
  onCompare: () => void;
};

export function ResearchSelection({
  selected, hiddenCount, addableCount, importing, comparing, onRemove, onClear, onAdd, onCompare,
}: SelectionProps) {
  const pick = useLocalePick();
  return (
    <section id="research-selection" tabIndex={-1} aria-labelledby="research-selection-title" className="min-w-0 rounded-2xl border border-rule bg-paper-2 p-4 focus:outline-none @3xl:sticky @3xl:top-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="research-selection-title" className="font-serif text-xl text-ink">{pick("Seçilen kaynaklar", "Selected sources")}</h2>
        {selected.length > 0 ? (
          <button type="button" onClick={onClear} className="min-h-8 rounded px-1 text-xs font-medium text-ink-3 hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent">
            {pick("Seçimi temizle", "Clear selection")}
          </button>
        ) : null}
      </div>
      {selected.length ? (
        <>
          <p className="mt-1 text-xs text-ink-3" role="status">
            {pick(`${selected.length} seçili`, `${selected.length} selected`)}
            {hiddenCount ? pick(` · ${hiddenCount} tanesi filtre dışında`, ` · ${hiddenCount} outside the filter`) : ""}
          </p>
          <ul className="mt-3 max-h-60 space-y-1.5 overflow-auto">
            {selected.map(({ url, title }) => (
              <li key={url} className="flex min-w-0 items-center gap-2 rounded-lg border border-rule bg-paper px-2.5 py-1 text-xs text-ink">
                <Check className="size-3.5 shrink-0 text-accent-ink" aria-hidden />
                <span className="flex-1 [overflow-wrap:anywhere]">{title || sourceHost(url)}</span>
                <button type="button" aria-label={pick(`Seçimden çıkar · ${title || sourceHost(url)}`, `Remove selection · ${title || sourceHost(url)}`)}
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-paper-3 focus-visible:outline-2 focus-visible:outline-accent" onClick={() => onRemove(url)}>
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2 text-sm leading-5 text-ink-3">{pick("Birden fazla sonucu birlikte eklemek veya karşılaştırmak için işaretle.", "Select results to add them together or compare them.")}</p>
      )}
      {selected.length ? (
        <div className="mt-3 grid gap-2 border-t border-rule pt-3">
          <Button size="sm" variant="ghost" className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none"
            disabled={!addableCount || importing} onClick={onAdd}>
            <Plus className="size-4" aria-hidden />
            {importing ? pick("Kaynaklar ekleniyor…", "Adding sources…")
              : addableCount ? pick(`${addableCount} kaynak ekle`, `Add ${addableCount} sources`)
              : pick("Seçilenler zaten eklendi", "Selection already added")}
          </Button>
          <Button size="sm" variant="ghost" className="shadow-none"
            disabled={selected.length < MIN_RESULTS || selected.length > MAX_RESULTS || comparing} onClick={onCompare}>
            <Sparkles className="size-4" aria-hidden />
            {comparing ? pick("Karşılaştırılıyor…", "Comparing…") : pick("Karşılaştır", "Compare")}
          </Button>
          {selected.length < MIN_RESULTS || selected.length > MAX_RESULTS ? (
            <p className="text-xs text-ink-3">{pick(`Karşılaştırmak için ${MIN_RESULTS}–${MAX_RESULTS} kaynak seç.`, `Select ${MIN_RESULTS}–${MAX_RESULTS} sources to compare.`)}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
