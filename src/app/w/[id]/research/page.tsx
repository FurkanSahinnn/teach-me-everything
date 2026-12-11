"use client";

import { Compass, Link2, Loader2, Search, Settings2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { ResearchComparison, type ComparisonState } from "@/components/research/ResearchComparison";
import { ResearchResults, ResearchSelection, type ImportProgress } from "@/components/research/ResearchResults";
import { AppShell } from "@/components/shell/AppShell";
import { AddUrlModal } from "@/components/sources/AddUrlModal";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { presetIsKeyless, resolveChatCredentialForPreset } from "@/lib/ai/anthropic-credential";
import { findChatOption } from "@/lib/ai/model-options";
import { getPreset } from "@/lib/ai/providers/presets";
import { useSources, useWorkspace } from "@/lib/db/hooks";
import type { SourceRecord } from "@/lib/db/types";
import { researchProviderRequiresKey, resolveResearchCredential } from "@/lib/research/credential";
import { ingestResearchUrl } from "@/lib/research/ingest";
import { RESEARCH_PRESETS } from "@/lib/research/providers/presets";
import type { ResearchProviderId } from "@/lib/research/providers/types";
import { SearchDispatchError, searchWithFallback, type SearchAttempt } from "@/lib/research/search/dispatch";
import { getSearchProvider } from "@/lib/research/search/registry";
import type { SearchResultItem } from "@/lib/research/search/types";
import { MAX_RESULTS, MIN_RESULTS, runSynthesis } from "@/lib/research/synthesis";
import { classifyUrl, researchUrlKey } from "@/lib/research/url-classifier";
import { useRouteParams } from "@/lib/utils/route-params";
import { findCustomEndpoint, usePrefs } from "@/stores/prefs";

type SearchOutcome =
  | { kind: "results"; query: string; results: SearchResultItem[]; provider?: string }
  | { kind: "error"; query: string; message: string; attempts: SearchAttempt[] };

const NO_RESULTS: SearchResultItem[] = [];

function searchKey(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ı", "i");
}

export default function ResearchPage() {
  const { id: workspaceId } = useRouteParams<{ id: string }>();
  const ws = useWorkspace(workspaceId);
  const t = useTranslations("research");
  const pick = useLocalePick();
  if (ws === null) notFound();

  return (
    <AppShell workspaceId={workspaceId} breadcrumb={ws ? [pick(ws.name, ws.nameEn ?? ws.name), t("arastirma")] : [t("arastirma")]}>
      {ws ? <ResearchWorkspace key={ws.id} workspaceId={ws.id} /> : (
        <div className="mx-auto max-w-[1160px] px-4 py-6 sm:px-6 lg:px-9"><Skeleton height={228} /></div>
      )}
    </AppShell>
  );
}

function ResearchWorkspace({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("research");
  const pick = useLocalePick();
  const { toast } = useToast();
  const searchProviders = usePrefs((state) => state.searchProviders);
  const chatModel = usePrefs((state) => state.modelBindings.chat);
  const readerBinding = usePrefs((state) => state.modelBindings.researchProvider);
  const reader = Object.hasOwn(RESEARCH_PRESETS, readerBinding) ? readerBinding as ResearchProviderId : "readability";
  const storedSources = useSources(workspaceId);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [searching, setSearching] = useState<{ query: string; label?: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [imports, setImports] = useState<Record<string, ImportProgress>>({});
  const [importing, setImporting] = useState(false);
  const [comparison, setComparison] = useState<ComparisonState>({ kind: "idle" });
  const [addLink, setAddLink] = useState(false);
  const searchRequest = useRef<AbortController | null>(null);
  const comparisonRequest = useRef<AbortController | null>(null);
  const importRequest = useRef<AbortController | null>(null);

  useEffect(() => () => {
    searchRequest.current?.abort();
    comparisonRequest.current?.abort();
    importRequest.current?.abort();
  }, []);

  const results = outcome?.kind === "results" ? outcome.results : NO_RESULTS;
  const picked = results.filter((result) => selected.has(result.url));
  const term = searchKey(filter.trim());
  const visible = term ? results.filter((result) =>
    [result.title, result.url, result.description].some((value) => searchKey(value).includes(term)),
  ) : results;
  const sourceIndex = useMemo(() => {
    const index = new Map<string, SourceRecord>();
    for (const source of storedSources ?? []) {
      if (source.ingestStatus !== "ready") continue;
      for (const url of [source.url, source.meta?.importedFromUrl]) {
        if (typeof url !== "string") continue;
        const key = researchUrlKey(url);
        if (key) index.set(key, source);
      }
    }
    return index;
  }, [storedSources]);

  function savedSource(url: string): string | undefined {
    const key = researchUrlKey(url);
    return key ? sourceIndex.get(key)?.id : undefined;
  }

  async function search(input: string): Promise<void> {
    const trimmed = input.trim();
    if (!trimmed || importRequest.current) return;
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearching({ query: trimmed });
    let next: SearchOutcome;
    try {
      const response = await searchWithFallback({
        query: trimmed,
        count: 10,
        providers: searchProviders,
        signal: controller.signal,
        onAttempt: ({ label }) => {
          if (!controller.signal.aborted) setSearching({ query: trimmed, label });
        },
      });
      const seen = new Set<string>();
      const valid = response.results.filter(({ url }) => {
        if (!/^https?:\/\//i.test(url)) return false;
        const key = researchUrlKey(url);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      next = { kind: "results", query: trimmed, results: valid, provider: String(response.providerId) };
    } catch (err) {
      const attempts = err instanceof SearchDispatchError ? err.attempted : [];
      if (attempts.some((attempt) => attempt.status === "skipped-empty") && !attempts.some((attempt) => attempt.status === "error")) {
        next = { kind: "results", query: trimmed, results: [] };
      } else {
        next = {
          kind: "error",
          query: trimmed,
          message: err instanceof SearchDispatchError
            ? pick("Arama sağlayıcılarını ve API anahtarlarını kontrol et.", "Check your search providers and API keys.")
            : err instanceof Error ? err.message : String(err),
          attempts,
        };
      }
    }
    if (controller.signal.aborted) return;
    searchRequest.current = null;
    comparisonRequest.current?.abort();
    comparisonRequest.current = null;
    setSearching(null);
    setOutcome(next);
    setSelected(new Set());
    setFilter("");
    setImports({});
    setComparison({ kind: "idle" });
  }

  function cancelSearch(): void {
    searchRequest.current?.abort();
    searchRequest.current = null;
    setSearching(null);
  }

  function toggle(url: string): void {
    setSelected((previous) => {
      const next = new Set(previous);
      if (!next.delete(url)) next.add(url);
      return next;
    });
  }

  function toggleVisible(): void {
    const allVisibleSelected = visible.every(({ url }) => selected.has(url));
    setSelected((previous) => {
      const next = new Set(previous);
      for (const { url } of visible) {
        if (allVisibleSelected) next.delete(url);
        else next.add(url);
      }
      return next;
    });
  }

  async function addSources(sources: SearchResultItem[]): Promise<void> {
    const pending = sources.filter(({ url }) => !savedSource(url) && imports[url]?.kind !== "added");
    if (!pending.length || importRequest.current || searchRequest.current) return;
    const controller = new AbortController();
    importRequest.current = controller;
    setImporting(true);
    const queued = Object.fromEntries(pending.map(({ url }) => [url, { kind: "queued" } as const]));
    setImports((previous) => ({ ...previous, ...queued }));
    let added = 0;
    let failed = 0;
    let apiKey: string | null | undefined;
    for (const { url } of pending) {
      if (controller.signal.aborted) break;
      setImports((previous) => ({ ...previous, [url]: { kind: "adding" } }));
      try {
        const needsKey = classifyUrl(url).kind === "web" && researchProviderRequiresKey(reader);
        if (needsKey && apiKey === undefined) apiKey = await resolveResearchCredential(reader);
        if (needsKey && !apiKey) throw new Error(pick(
          `${RESEARCH_PRESETS[reader].label} anahtarı eksik. Arama ve araştırma ayarlarını kontrol et.`,
          `No key for ${RESEARCH_PRESETS[reader].label}. Check your search and research settings.`,
        ));
        const imported = await ingestResearchUrl({
          workspaceId, rawInput: url, webProvider: reader, signal: controller.signal,
          ...(needsKey && apiKey ? { apiKey } : {}),
        });
        if (controller.signal.aborted) break;
        setImports((previous) => ({ ...previous, [url]: { kind: "added", sourceId: imported.source.id } }));
        added++;
      } catch (err) {
        if (controller.signal.aborted) break;
        setImports((previous) => ({
          ...previous,
          [url]: { kind: "error", message: err instanceof Error ? err.message : String(err) },
        }));
        failed++;
      }
    }
    if (controller.signal.aborted) return;
    importRequest.current = null;
    setImporting(false);
    toast({
      variant: failed ? added ? "warn" : "error" : "success",
      title: added ? t("kaynak_eklendi_toast", { n: added }) : t("kaynak_hata_toast"),
      ...(added && failed ? { description: t("kaynak_hata_toast") } : {}),
    });
  }

  async function compare(sources: SearchResultItem[]): Promise<void> {
    if (sources.length < MIN_RESULTS || sources.length > MAX_RESULTS || comparisonRequest.current) return;
    const controller = new AbortController();
    comparisonRequest.current = controller;
    const selection = { sources, query: outcome?.query ?? query };
    setComparison({ kind: "loading", ...selection });
    try {
      const option = findChatOption(chatModel);
      if (!option) throw new Error(pick("Ayarlar’dan bir sohbet modeli seç.", "Choose a chat model in Settings."));
      const baseUrl = getPreset(option.presetId)?.baseUrl ?? findCustomEndpoint(option.presetId)?.baseUrl ?? "";
      const credential = await resolveChatCredentialForPreset(option.presetId)
        ?? (presetIsKeyless(option.presetId, baseUrl) ? { apiKey: "" } : null);
      if (!credential) throw new Error(pick(`${option.label} için anahtar bulunamadı.`, `No credential for ${option.label}.`));
      controller.signal.throwIfAborted();
      const result = await runSynthesis({ results: sources, modelId: chatModel, ...credential, signal: controller.signal });
      if (!controller.signal.aborted) setComparison({ kind: "ready", ...selection, result });
    } catch (err) {
      if (!controller.signal.aborted) setComparison({
        kind: "error", ...selection, message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (comparisonRequest.current === controller) comparisonRequest.current = null;
    }
  }

  const hasSearchProvider = searchProviders.some((entry) => entry.enabled && getSearchProvider(entry.id));
  const providerName = outcome?.kind === "results" && outcome.provider ? getSearchProvider(outcome.provider)?.label : null;
  const addableCount = picked.filter(({ url }) => !savedSource(url) && imports[url]?.kind !== "added").length;

  return (
    <div className="@container mx-auto max-w-[1240px] px-4 py-5 sm:px-6 lg:px-9 lg:py-7">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
            <Compass className="size-5" aria-hidden />
          </span>
          <h1 className="font-serif text-[clamp(1.85rem,4vw,2.5rem)] leading-none tracking-tight text-ink">{t("arastirma")}</h1>
        </div>
        <Button size="sm" variant="ghost" className="shadow-none" onClick={() => setAddLink(true)}>
          <Link2 className="size-4" aria-hidden />
          {pick("Bağlantı ekle", "Add link")}
        </Button>
      </header>

      <section aria-labelledby="research-search-title" className="relative overflow-hidden rounded-3xl border border-accent-soft bg-paper-2 p-4 sm:p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_72%)]" aria-hidden />
        <div className="relative">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="research-search-title" className="font-serif text-[clamp(1.55rem,3.5vw,2.1rem)] leading-tight tracking-tight text-ink">
                {pick("Web’de kaynak bul", "Find sources on the web")}
              </h2>
              <p className="mt-1 text-sm text-ink-3">{pick("Sonuçları karşılaştır ve işine yarayanları çalışma alanına ekle.", "Compare results and add useful sources to your workspace.")}</p>
            </div>
            <Link href="/settings/research" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-1 text-xs font-medium text-ink-3 hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent">
              <Settings2 className="size-3.5" aria-hidden />{pick("Arama ayarları", "Search settings")}
            </Link>
          </div>
          <form role="search" aria-label={pick("Web’de kaynak ara", "Search the web for sources")}
            className="flex flex-wrap items-stretch gap-2"
            onSubmit={(event) => { event.preventDefault(); if (!searching) void search(query); }}>
            <label className="flex min-w-0 flex-[1_1_13rem] items-center gap-2.5 rounded-xl border border-rule-strong bg-paper px-3 focus-within:border-accent">
              <Search className="size-4 shrink-0 text-accent-ink" aria-hidden />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search_placeholder")}
                aria-label={pick("Arama sorgusu", "Search query")}
                className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
            </label>
            {searching ? (
              <Button variant="ghost" onClick={cancelSearch}>{pick("Aramayı iptal et", "Cancel search")}</Button>
            ) : (
              <Button type="submit" variant="ghost" className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none" disabled={!query.trim() || importing || !hasSearchProvider}>{t("ara")}</Button>
            )}
          </form>
          {!hasSearchProvider ? <p className="mt-3 text-sm text-ink-3">{pick("Arama yapmak için ayarlardan bir sağlayıcıyı etkinleştir.", "Enable a provider in Search settings to search the web.")}</p> : null}
        </div>
      </section>

      {searching ? (
        <div className="mt-4 rounded-2xl border border-rule bg-paper-2 p-4" role="status">
          <p className="flex items-center gap-2 text-sm text-ink-3">
            <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
            {searching.label ? pick(`${searching.label} ile aranıyor`, `Searching with ${searching.label}`) : t("araniyor")}
          </p>
          <Skeleton className="mt-3" height={32} />
        </div>
      ) : outcome?.kind === "error" ? (
        <section className="mt-4 rounded-2xl border border-err/35 bg-paper-2 p-4">
          <h2 className="text-base font-semibold text-ink">{t("arama_yapilamadi")}</h2>
          <p className="mt-1 text-sm text-ink-3" role="alert">{outcome.message}</p>
          {outcome.attempts.filter((attempt) => attempt.status === "error").map((attempt) => (
            <p key={attempt.id} className="mt-2 text-xs text-ink-3 [overflow-wrap:anywhere]">
              {getSearchProvider(attempt.id)?.label ?? attempt.id} · {attempt.error}
            </p>
          ))}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button size="sm" variant="ghost" onClick={() => void search(outcome.query)}>{t("yeniden_dene")}</Button>
            <Link href="/settings/providers" className="rounded text-sm text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">{pick("API anahtarları", "API keys")}</Link>
          </div>
        </section>
      ) : outcome?.kind === "results" && !results.length ? (
        <section className="mt-4 rounded-2xl border border-rule bg-paper-2 p-5">
          <h2 className="font-serif text-xl text-ink">{t("sonuc_yok_baslik")}</h2>
          <p className="mt-1 text-sm text-ink-3">{pick(`“${outcome.query}” için sonuç bulunamadı. Sorgunu değiştirip yeniden dene.`, `No matches for “${outcome.query}”. Change the query and try again.`)}</p>
        </section>
      ) : outcome?.kind === "results" ? (
        <>
          <ResearchComparison state={comparison} workspaceId={workspaceId}
            onRetry={(sources) => void compare(sources)}
            onCancel={() => {
              comparisonRequest.current?.abort();
              comparisonRequest.current = null;
              setComparison({ kind: "idle" });
            }}
          />
          <div className="mt-5 grid items-start gap-4 @3xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
            <ResearchResults
              query={outcome.query} provider={providerName ?? null} count={results.length} visible={visible}
              filter={filter} onFilterChange={setFilter} selected={selected}
              onToggle={toggle} onToggleVisible={toggleVisible} imports={imports}
              savedSource={savedSource} workspaceId={workspaceId} importing={importing}
              onAdd={(result) => void addSources([result])}
            />
            <ResearchSelection
              selected={picked} hiddenCount={picked.length - visible.filter(({ url }) => selected.has(url)).length}
              addableCount={addableCount} importing={importing} comparing={comparison.kind === "loading"}
              onRemove={toggle} onClear={() => setSelected(new Set())}
              onAdd={() => void addSources(picked)}
              onCompare={() => void compare(picked)}
            />
          </div>
        </>
      ) : null}
      <AddUrlModal workspaceId={workspaceId} open={addLink} onClose={() => setAddLink(false)} />
    </div>
  );
}
