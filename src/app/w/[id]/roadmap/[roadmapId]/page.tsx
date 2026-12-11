"use client";

import { ArrowRight, Check, ChevronLeft, ChevronRight, Circle, GitBranch, List, Lock, Route } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NodeInspector } from "@/components/roadmap/NodeInspector";
import { RoadmapCanvas } from "@/components/roadmap/RoadmapCanvas";
import { AppShell } from "@/components/shell/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useRoadmap, useRoadmapCompleteNodeIds, useRoadmapEdges, useRoadmapNodes, useWorkspace } from "@/lib/db/hooks";
import { moveRoadmapNode, resetRoadmapLayout } from "@/lib/db/roadmaps";
import { buildRoadmapLayoutGraph, runRoadmapLayout } from "@/lib/roadmap/layout";
import type { RoadmapEdgeRecord, RoadmapNodeRecord } from "@/lib/roadmap/types";
import { cn } from "@/lib/utils/cn";
import { useRouteParams } from "@/lib/utils/route-params";
import { usePrefs } from "@/stores/prefs";

const NO_NODES: RoadmapNodeRecord[] = [];
const NO_EDGES: RoadmapEdgeRecord[] = [];

export default function RoadmapDetailPage() {
  const params = useRouteParams();
  const workspaceId = params.id === "_" ? undefined : params.id;
  const roadmapId = params.roadmapId === "_" ? undefined : params.roadmapId;
  const pick = useLocalePick();
  const workspace = useWorkspace(workspaceId);
  const roadmap = useRoadmap(roadmapId);
  const nodes = useRoadmapNodes(roadmapId) ?? NO_NODES;
  const edges = useRoadmapEdges(roadmapId) ?? NO_EDGES;
  const completedIds = useRoadmapCompleteNodeIds(roadmapId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<"steps" | "map">("steps");
  const prefLocale = usePrefs((s) => s.locale);
  const [viewLocale, setViewLocale] = useState(prefLocale);
  const detailsRef = useRef<HTMLDivElement>(null);
  const focusOrigin = useRef<HTMLElement | SVGElement | null>(null);
  const isBoth = roadmap?.langMode === "both";

  const displayNodes = useMemo(() => (
    isBoth && viewLocale === "en"
      ? nodes.map((node) => ({
          ...node,
          title: node.titleEn ?? node.title,
          description: node.descriptionEn ?? node.description,
        }))
      : nodes
  ), [nodes, isBoth, viewLocale]);

  const nodeIndex = useMemo(() => new Map(displayNodes.map((node) => [node.id, node])), [displayNodes]);
  const prerequisites = useMemo(() => {
    const byTarget = new Map<string, Set<string>>();
    for (const node of displayNodes) {
      if (node.parentId && nodeIndex.has(node.parentId)) byTarget.set(node.id, new Set([node.parentId]));
    }
    for (const edge of edges) {
      if (!nodeIndex.has(edge.fromNodeId) || !nodeIndex.has(edge.toNodeId)) continue;
      const incoming = byTarget.get(edge.toNodeId) ?? new Set<string>();
      incoming.add(edge.fromNodeId);
      byTarget.set(edge.toNodeId, incoming);
    }
    return byTarget;
  }, [displayNodes, edges, nodeIndex]);
  const completeSet = useMemo(() => new Set(completedIds), [completedIds]);
  const rows = useMemo(() => {
    const layout = runRoadmapLayout(buildRoadmapLayoutGraph(displayNodes, edges), { sweeps: 0 });
    const layers = new Map(layout.nodes.map((node) => [node.id, node.layer]));
    const children = new Map<string | null, RoadmapNodeRecord[]>();
    for (const node of displayNodes) {
      const parentId = node.parentId && nodeIndex.has(node.parentId) ? node.parentId : null;
      const siblings = children.get(parentId) ?? [];
      siblings.push(node);
      children.set(parentId, siblings);
    }
    for (const siblings of children.values()) {
      siblings.sort((a, b) => (layers.get(a.id) ?? 0) - (layers.get(b.id) ?? 0));
    }
    function flatten(parentId: string | null): RoadmapNodeRecord[] {
      return (children.get(parentId) ?? []).flatMap((node) => [node, ...flatten(node.id)]);
    }
    return flatten(null);
  }, [displayNodes, edges, nodeIndex]);

  const steps = rows.map((node) => {
    const waiting = [...(prerequisites.get(node.id) ?? [])].filter((id) => !completeSet.has(id));
    return { node, waiting, done: completeSet.has(node.id) };
  });
  const next = steps.find((step) => !step.done && step.waiting.length === 0);
  const doneCount = nodes.filter((node) => completeSet.has(node.id)).length;
  const selected = steps.find((step) => step.node.id === selectedId);
  const title = isBoth && viewLocale === "en" ? roadmap.titleEn ?? roadmap.title : roadmap?.title;
  const pageLabel = pick("Yol haritası", "Roadmap");
  const inWorkspace = roadmap && roadmap.workspaceId === workspaceId;

  const handleMoveNode = useCallback((id: string, x: number, y: number) => {
    void moveRoadmapNode(id, x, y);
  }, []);
  const handleResetLayout = useCallback(() => {
    if (roadmapId) void resetRoadmapLayout(roadmapId);
  }, [roadmapId]);

  function selectStep(id: string | null): void {
    if (!id) {
      setSelectedId(null);
      focusOrigin.current?.focus({ preventScroll: true });
      focusOrigin.current = null;
      return;
    }
    if (!detailsRef.current?.contains(document.activeElement)) {
      const active = document.activeElement;
      focusOrigin.current = active instanceof HTMLElement || active instanceof SVGElement ? active : null;
    }
    if (id === selectedId) detailsRef.current?.focus();
    setSelectedId(id);
  }

  useEffect(() => {
    if (selectedId) detailsRef.current?.focus();
  }, [selectedId]);

  return (
    <AppShell
      workspaceId={workspaceId}
      title={inWorkspace ? title ?? pageLabel : pageLabel}
      breadcrumb={workspace && inWorkspace ? [pick(workspace.name, workspace.nameEn ?? workspace.name), pageLabel, title ?? pageLabel] : undefined}
    >
      <div className="@container mx-auto w-full max-w-[1240px] px-4 py-5 sm:px-6 lg:px-9 lg:py-7">
        {workspaceId ? (
          <Link href={`/w/${workspaceId}/roadmap`} className="mb-3 inline-flex min-h-8 items-center gap-1 rounded-md text-sm font-medium text-ink-3 hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <ChevronLeft className="size-4" aria-hidden />
            {pick("Tüm yol haritaları", "All roadmaps")}
          </Link>
        ) : null}

        {roadmap === undefined ? <Skeleton variant="rect" height={216} /> : null}
        {roadmap !== undefined && !inWorkspace ? (
          <h1 className="rounded-2xl border border-rule bg-paper-2 p-6 text-xl text-ink">{pick("Yol haritası bulunamadı.", "Roadmap not found.")}</h1>
        ) : null}
        {inWorkspace ? (
          <>
            <header className="grid gap-4 rounded-3xl border border-accent-soft bg-paper-2 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_74%)] p-4 sm:p-6 @2xl:grid-cols-[minmax(0,1fr)_minmax(12rem,1fr)] @3xl:grid-cols-[minmax(0,1fr)_minmax(16rem,0.65fr)]">
              <div className="min-w-0">
                <h1 className="font-serif text-[clamp(1.8rem,4vw,2.75rem)] leading-[1.1] tracking-tight text-ink [overflow-wrap:anywhere]">{title}</h1>
                {roadmap.goal || roadmap.topic !== title ? (
                  <p className="mt-2 max-w-[56ch] text-sm leading-6 text-ink-3 [overflow-wrap:anywhere]">{roadmap.goal || roadmap.topic}</p>
                ) : null}
                {isBoth ? (
                  <div role="group" aria-label={pick("İçerik dili", "Content language")} className="mt-3 inline-flex gap-1 rounded-lg border border-rule bg-paper p-1">
                    {(["tr", "en"] as const).map((language) => (
                      <button key={language} type="button" aria-pressed={viewLocale === language} onClick={() => setViewLocale(language)}
                        className={cn("min-h-7 rounded-md px-2 text-xs font-semibold uppercase focus-visible:outline-2 focus-visible:outline-accent",
                          viewLocale === language ? "bg-accent-wash text-accent-ink" : "text-ink-3 hover:text-ink")}>
                        {language}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="rounded-2xl border border-accent-soft bg-paper/80 p-3.5 sm:p-4">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold text-ink">{pick("İlerleme", "Progress")}</span>
                  <span className="text-xs tabular-nums text-ink-3" aria-live="polite">{pick(`${doneCount} / ${nodes.length} adım`, `${doneCount} / ${nodes.length} steps`)}</span>
                </div>
                <progress className="study-progress" max={nodes.length || 1} value={doneCount} aria-label={pick("Yol haritası ilerlemesi", "Roadmap progress")} />
                {next ? (
                  <button type="button" onClick={() => selectStep(next.node.id)} className="mt-3 flex w-full items-center gap-2 rounded-xl border border-accent-soft bg-accent-wash px-3 py-2 text-start text-accent-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs">{pick("Sıradaki adım", "Next step")}</span>
                      <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{next.node.title}</span>
                    </span>
                    <ArrowRight className="size-4 shrink-0" aria-hidden />
                  </button>
                ) : nodes.length > 0 && doneCount === nodes.length ? (
                  <p className="mt-3 flex items-center gap-2 text-sm font-medium text-accent-ink"><Check className="size-4" aria-hidden />{pick("Tüm adımlar tamamlandı.", "All steps complete.")}</p>
                ) : null}
              </div>
            </header>

            {nodes.length > 0 ? (
              <div className="mt-5 grid items-start gap-4 @3xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <section aria-labelledby="roadmap-steps" className="min-w-0 overflow-hidden rounded-2xl border border-rule bg-paper-2">
                  <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-3">
                    <h2 id="roadmap-steps" className="text-sm font-semibold text-ink">{pick("Çalışma planı", "Study plan")}</h2>
                    <div role="group" aria-label={pick("Görünüm", "View")} className="flex gap-1 rounded-xl border border-rule bg-paper p-1">
                      {([
                        { value: "steps", icon: List, label: pick("Adımlar", "Steps") },
                        { value: "map", icon: GitBranch, label: pick("Harita", "Map") },
                      ] as const).map(({ value, icon: Icon, label }) => (
                        <button key={value} type="button" onClick={() => setView(value)} aria-pressed={view === value}
                          className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-accent",
                            view === value ? "bg-accent-wash text-accent-ink" : "text-ink-3 hover:text-ink")}>
                          <Icon className="size-3.5" aria-hidden />{label}
                        </button>
                      ))}
                    </div>
                  </header>
                  {view === "map" ? (
                    <div className="h-[clamp(20rem,55vh,40rem)] bg-paper bg-[radial-gradient(var(--color-rule)_1px,transparent_1px)] bg-size-[18px_18px]">
                      <RoadmapCanvas nodes={displayNodes} edges={edges} selectedId={selectedId} onSelectNode={selectStep} completeIds={completeSet} onMoveNode={handleMoveNode} onResetLayout={handleResetLayout} />
                    </div>
                  ) : (
                    <ul className="max-h-[min(58vh,36rem)] space-y-1.5 overflow-auto p-2.5 sm:p-3">
                      {steps.map(({ node, done, waiting }) => {
                        const Icon = done ? Check : waiting.length ? Lock : Circle;
                        return (
                          <li key={node.id} style={{ marginInlineStart: node.depth * 12 }}>
                            <button type="button" onClick={() => selectStep(node.id)} aria-pressed={selectedId === node.id}
                              className={cn("flex min-h-13 w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-start focus-visible:outline-2 focus-visible:outline-accent sm:gap-3",
                                selectedId === node.id ? "border-accent-soft bg-accent-wash" : "border-rule bg-paper hover:border-accent-soft hover:bg-paper-3")}>
                              <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg border border-rule bg-paper-2", done || !waiting.length ? "text-accent-ink" : "text-ink-3")}>
                                <Icon className="size-4" aria-hidden />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{node.title}</span>
                                <span className="mt-0.5 block text-xs text-ink-3">
                                  {done ? pick("Tamamlandı", "Completed") : waiting.length ? pick("Önkoşul bekliyor", "Prerequisite pending") : pick("Başlamaya hazır", "Ready to start")}
                                </span>
                              </span>
                              <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
                {selected ? (
                  <div ref={detailsRef} tabIndex={-1} className="min-w-0 rounded-2xl focus:outline-none">
                    <NodeInspector
                      key={selected.node.id}
                      roadmap={roadmap}
                      node={selected.node}
                      hasChildren={nodes.some((node) => node.parentId === selected.node.id)}
                      pendingPrerequisites={selected.waiting.map((id) => ({ id, title: nodeIndex.get(id)?.title ?? id }))}
                      onSelectPrerequisite={selectStep}
                      onClose={() => selectStep(null)}
                    />
                  </div>
                ) : (
                  <div className="flex items-start gap-3 rounded-2xl border border-rule bg-paper-2 p-4 text-sm text-ink-3">
                    <Route className="mt-0.5 size-4 shrink-0 text-accent-ink" aria-hidden />
                    {pick("Açıklamasını ve çalışma seçeneklerini görmek için bir adım seç.", "Select a step to see its description and study options.")}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-5 rounded-2xl border border-rule bg-paper-2 p-4 text-sm text-ink-3">{pick("Bu yol haritasında henüz adım yok.", "This roadmap has no steps yet.")}</p>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
