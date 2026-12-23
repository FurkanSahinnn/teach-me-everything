"use client";

import { ArrowRight, BookOpen, Network, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ConceptInspector } from "@/components/concepts/ConceptInspector";
import { MindMapCanvas } from "@/components/concepts/MindMapCanvas";
import { ExtractConceptsModal } from "@/components/settings/ExtractConceptsModal";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { ConceptEdgeRecord, ConceptRecord } from "@/lib/concepts/types";
import { useConceptEdgesByWorkspace, useConceptsByWorkspace, useSources, useWorkspace } from "@/lib/db/hooks";
import { cn } from "@/lib/utils/cn";
import { useRouteParams } from "@/lib/utils/route-params";
import { usePrefs } from "@/stores/prefs";

const NO_CONCEPTS: ConceptRecord[] = [];
const NO_EDGES: ConceptEdgeRecord[] = [];

export default function MindMapPage() {
  const { id: workspaceId } = useRouteParams<{ id: string }>();
  const workspace = useWorkspace(workspaceId);
  const loadedConcepts = useConceptsByWorkspace(workspaceId);
  const loadedEdges = useConceptEdgesByWorkspace(workspaceId);
  const concepts = loadedConcepts ?? NO_CONCEPTS;
  const edges = loadedEdges ?? NO_EDGES;
  const sources = useSources(workspaceId);
  const locale = usePrefs((state) => state.locale);
  const pick = useLocalePick();
  // Not seeded from `locale`: on a page load the first render has the default one.
  const [chosenLocale, setViewLocale] = useState<typeof locale | null>(null);
  const viewLocale = chosenLocale ?? locale;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const [search, setSearch] = useState("");
  const [extractOpen, setExtractOpen] = useState(false);
  const hasBilingual = concepts.some((concept) => concept.labelEn !== undefined);
  const displayed = useMemo(() => {
    if (!hasBilingual || viewLocale !== "en") return concepts;
    return concepts.map((concept) => ({
      ...concept,
      label: concept.labelEn ?? concept.label,
      ...(concept.definitionEn !== undefined ? { definition: concept.definitionEn } : {}),
    }));
  }, [concepts, hasBilingual, viewLocale]);
  const selected = displayed.find((concept) => concept.id === selectedId) ?? null;
  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(viewLocale);
    return displayed.filter((concept) => [concept.label, concept.labelEn, concept.definition].some((field) =>
      field?.toLocaleLowerCase(viewLocale).includes(query),
    )).sort((a, b) => a.label.localeCompare(b.label, viewLocale));
  }, [displayed, search, viewLocale]);

  if (workspace === null) notFound();
  const title = pick("Zihin haritası", "Mind map");
  const hasReadySource = sources.some((source) => source.ingestStatus === "ready");

  function explore(id: string | null) {
    setSelectedId(id);
    setFocus(id ? { id } : null);
  }

  return (
    <AppShell
      workspaceId={workspaceId}
      breadcrumb={[pick(workspace?.name ?? "", workspace?.nameEn ?? workspace?.name ?? ""), title]}
    >
      <div className="@container mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-9 lg:py-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
              <Network className="size-5" aria-hidden />
            </span>
            <div>
              <h1 className="font-serif text-[clamp(1.85rem,4vw,2.5rem)] leading-none tracking-[-0.04em] text-ink">{title}</h1>
              {concepts.length > 0 ? (
                <p className="mt-2 text-sm text-ink-3">
                  {pick(`${concepts.length} kavram · ${edges.length} bağlantı`, `${concepts.length} concepts · ${edges.length} connections`)}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasBilingual ? (
              <SegmentedControl
                value={viewLocale}
                options={[{ value: "tr", label: "TR" }, { value: "en", label: "EN" }]}
                onChange={setViewLocale}
                ariaLabel={pick("Kavram dili", "Concept language")}
              />
            ) : null}
            {hasReadySource ? (
              <Button variant="ghost" size="sm" onClick={() => setExtractOpen(true)} className="border-accent-soft bg-accent-wash text-accent-ink shadow-none">
                <Sparkles className="size-4" aria-hidden />
                {pick("Kavramları çıkar", "Extract concepts")}
              </Button>
            ) : null}
          </div>
        </header>

        {!loadedConcepts || !loadedEdges ? (
          <Skeleton variant="rect" height={400} />
        ) : concepts.length === 0 ? (
          <section className="grid min-h-80 place-items-center rounded-3xl border border-dashed border-rule-strong bg-paper-2 px-6 py-12 text-center">
            <div className="max-w-[30rem]">
              <Network className="mx-auto mb-4 size-8 text-accent" aria-hidden />
              <h2 className="font-serif text-3xl text-ink">{pick("Fikirler nasıl bağlanıyor?", "How do the ideas connect?")}</h2>
              <p className="mt-3 text-sm leading-6 text-ink-3">
                {hasReadySource
                  ? pick("Kaynaklarından kavramları çıkar ve aralarındaki bağlantıları haritada keşfet.", "Extract concepts from your sources and explore how they connect.")
                  : pick("Haritayı oluşturmak için bu çalışma alanına bir kaynak ekle ve hazırlanmasını bekle.", "Add a source to this workspace and let it finish indexing to build a map.")}
              </p>
              {!hasReadySource ? (
                <Link href={`/w/${workspaceId}`} className="mt-5 inline-flex items-center gap-2 rounded-xl border border-rule bg-paper px-4 py-2.5 text-sm font-semibold text-ink hover:border-accent">
                  <BookOpen className="size-4" aria-hidden /> {pick("Kaynaklara git", "Go to sources")}
                </Link>
              ) : null}
            </div>
          </section>
        ) : (
          <div className="grid items-start gap-4 [--map-height:clamp(310px,57dvh,760px)] @3xl:grid-cols-[minmax(0,1fr)_minmax(16rem,19rem)]">
            <section className="min-w-0 overflow-hidden rounded-2xl border border-rule bg-paper">
              <div className="flex items-center justify-between border-b border-rule px-4 py-3">
                <h2 className="text-sm font-semibold text-ink">{pick("Bağlantılar", "Connections")}</h2>
                <span className="hidden text-xs text-ink-3 @lg:inline">{pick("Sürükleyerek gezin", "Drag to pan")}</span>
              </div>
              <div className="relative h-[var(--map-height)] overflow-hidden bg-paper-2 [background-image:radial-gradient(var(--color-rule-strong)_0.6px,transparent_0.6px)] [background-size:20px_20px]">
                <MindMapCanvas
                  concepts={displayed}
                  edges={edges}
                  selectedId={selected?.id ?? null}
                  focus={focus}
                  onSelect={setSelectedId}
                />
              </div>
            </section>
            <aside aria-label={pick("Kavramları keşfet", "Explore concepts")} className="min-w-0 rounded-2xl border border-rule bg-paper @3xl:max-h-[calc(var(--map-height)+46px)] @3xl:overflow-y-auto @3xl:overscroll-contain">
              <div className="border-b border-rule p-4">
                <label htmlFor="concept-search" className="mb-2 block text-sm font-semibold text-ink">{pick("Kavramlar", "Concepts")}</label>
                <div className="flex items-center gap-2 rounded-xl border border-rule-strong bg-paper-2 px-3 focus-within:border-accent">
                  <Search className="size-4 shrink-0 text-ink-3" aria-hidden />
                  <input
                    id="concept-search"
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={pick("Kavram ara…", "Search concepts…")}
                    className="min-h-10 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
                  />
                </div>
                <div className="mt-3 max-h-40 overflow-y-auto overscroll-contain">
                  {matches.length ? (
                    <ul className="space-y-1">
                      {matches.map((concept) => (
                        <li key={concept.id}>
                          <button
                            type="button"
                            aria-pressed={selected?.id === concept.id}
                            onClick={() => explore(concept.id)}
                            className={cn(
                              "flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                              selected?.id === concept.id ? "bg-accent-wash font-semibold text-accent-ink" : "text-ink-2 hover:bg-paper-2",
                            )}
                          >
                            <span>{concept.label}</span>
                            <ArrowRight className="size-3.5 shrink-0" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p role="status" className="px-2 py-2 text-sm text-ink-3">{pick("Eşleşen kavram yok.", "No matching concepts.")}</p>
                  )}
                </div>
              </div>
              <ConceptInspector concept={selected} concepts={displayed} edges={edges} onSelect={explore} />
            </aside>
          </div>
        )}
      </div>
      {extractOpen ? <ExtractConceptsModal open workspaceId={workspaceId} onClose={() => setExtractOpen(false)} /> : null}
    </AppShell>
  );
}
