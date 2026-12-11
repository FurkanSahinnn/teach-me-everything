"use client";

import { Maximize, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { buildLayoutGraph, runForceLayout } from "@/lib/concepts/layout";
import type { ConceptEdgeKind, ConceptEdgeRecord, ConceptRecord } from "@/lib/concepts/types";
import { usePrefs } from "@/stores/prefs";

const NODE_WIDTH = 176;
const NODE_HEIGHT = 44;
const EDGE_DASH: Record<ConceptEdgeKind, number[]> = {
  "is-a": [],
  "part-of": [7, 3],
  related: [2, 5],
  "depends-on": [7, 3, 2, 3],
};

type Viewport = { scale: number; x: number; y: number };
type Size = { width: number; height: number };
type Point = { x: number; y: number };
type Gesture = { id: number; origin: Point; viewport: Viewport; moved: boolean };
type Props = {
  concepts: ConceptRecord[];
  edges: ConceptEdgeRecord[];
  selectedId: string | null;
  focus: { id: string } | null;
  onSelect: (id: string | null) => void;
};

function zoomAround(v: Viewport, anchor: Point, factor: number): Viewport {
  const scale = Math.max(0.08, Math.min(3, v.scale * factor));
  const ratio = scale / v.scale;
  return {
    scale,
    x: anchor.x - (anchor.x - v.x) * ratio,
    y: anchor.y - (anchor.y - v.y) * ratio,
  };
}

export function MindMapCanvas({ concepts, edges, selectedId, focus, onSelect }: Props) {
  const pick = useLocalePick();
  const theme = usePrefs((state) => state.theme);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<{ focus: Props["focus"]; view: Viewport } | null>(null);
  const graph = useMemo(() => runForceLayout(buildLayoutGraph(concepts, edges), {
    width: 900,
    height: 700,
    iterations: concepts.length > 200 ? 80 : 175,
    charge: -1800,
    linkDistance: 204,
    nodeSize: { width: NODE_WIDTH + 16, height: NODE_HEIGHT + 14 },
  }), [concepts, edges]);
  const byId = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph]);
  const bounds = useMemo(() => {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const node of graph.nodes) {
      left = Math.min(left, node.x - NODE_WIDTH / 2);
      top = Math.min(top, node.y - NODE_HEIGHT / 2);
      right = Math.max(right, node.x + NODE_WIDTH / 2);
      bottom = Math.max(bottom, node.y + NODE_HEIGHT / 2);
    }
    return graph.nodes.length ? { left, top, right, bottom } : { left: 0, top: 0, right: 1, bottom: 1 };
  }, [graph]);
  const fitted = useMemo(() => {
    const scale = Math.max(0.01, Math.min(1.25,
      (size.width - 64) / (bounds.right - bounds.left),
      (size.height - 84) / (bounds.bottom - bounds.top),
    ));
    return {
      scale,
      x: size.width / 2 - (bounds.right + bounds.left) * scale / 2,
      y: size.height / 2 - (bounds.bottom + bounds.top) * scale / 2,
    };
  }, [bounds, size]);
  const centered = useMemo(() => {
    const node = focus ? byId.get(focus.id) : undefined;
    if (!node) return fitted;
    const scale = Math.max(0.9, fitted.scale);
    return {
      scale,
      x: size.width / 2 - node.x * scale,
      y: size.height / 2 - node.y * scale,
    };
  }, [focus, byId, fitted, size]);
  const view = viewport?.focus === focus ? viewport.view : centered;
  const updateView = useCallback((next: Viewport | ((current: Viewport) => Viewport)) => {
    setViewport((current) => ({
      focus,
      view: typeof next === "function"
        ? next(current?.focus === focus ? current.view : centered)
        : next,
    }));
  }, [centered, focus]);
  const related = useMemo(() => {
    const ids = new Set<string>();
    for (const edge of graph.links) {
      if (edge.source === selectedId) ids.add(edge.target);
      if (edge.target === selectedId) ids.add(edge.source);
    }
    return ids;
  }, [graph, selectedId]);

  useLayoutEffect(() => {
    const area = canvasRef.current?.parentElement;
    if (!area) return;
    function measure(entry: Element) {
      const rect = entry.getBoundingClientRect();
      const width = Math.floor(rect.width);
      const height = Math.floor(rect.height);
      setSize((prev) => prev.width === width && prev.height === height ? prev : { width, height });
    }
    measure(area);
    const observer = new ResizeObserver(() => measure(area));
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.width || !size.height) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);
    const style = getComputedStyle(document.documentElement);
    const color = (token: string) => style.getPropertyValue("--color-" + token).trim();

    for (const link of graph.links) {
      const a = byId.get(link.source);
      const b = byId.get(link.target);
      if (!a || !b) continue;
      const active = a.id === selectedId || b.id === selectedId;
      ctx.globalAlpha = !selectedId || active ? 1 : 0.24;
      ctx.strokeStyle = color(active ? "accent" : "rule-strong");
      ctx.lineWidth = active ? 2.5 : 1.5;
      ctx.setLineDash(EDGE_DASH[link.kind]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    ctx.setLineDash([]);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "600 13px " + style.getPropertyValue("--font-sans").trim();
    const nodes = selectedId
      ? [...graph.nodes.filter((node) => node.id !== selectedId), ...graph.nodes.filter((node) => node.id === selectedId)]
      : graph.nodes;
    for (const node of nodes) {
      const active = node.id === selectedId;
      ctx.globalAlpha = !selectedId || active || related.has(node.id) ? 1 : 0.47;
      ctx.fillStyle = color(active ? "accent-wash" : "paper-2");
      ctx.strokeStyle = color(active ? "accent" : "rule-strong");
      ctx.lineWidth = active ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(node.x - NODE_WIDTH / 2, node.y - NODE_HEIGHT / 2, NODE_WIDTH, NODE_HEIGHT, 11);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color(active || node.kind === "concept" ? "accent" : "ink-3");
      ctx.beginPath();
      ctx.arc(node.x - NODE_WIDTH / 2 + 15, node.y, 3.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = color(active ? "accent-ink" : "ink");
      let label = node.label;
      while (label.length > 1 && ctx.measureText(label).width > NODE_WIDTH - 39) {
        label = label.endsWith("…") ? label.slice(0, -2) + "…" : label.slice(0, -1) + "…";
      }
      ctx.fillText(label, node.x - NODE_WIDTH / 2 + 26, node.y, NODE_WIDTH - 35);
    }
    ctx.globalAlpha = 1;
  }, [byId, graph, related, selectedId, size, theme, view]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = canvas.getBoundingClientRect();
      const point = { x: event.clientX - box.left, y: event.clientY - box.top };
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.height : 1);
      updateView((current) => zoomAround(current, point, Math.exp(-delta * 0.0015)));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [updateView]);

  function zoom(factor: number) {
    updateView((current) => zoomAround(current, { x: size.width / 2, y: size.height / 2 }, factor));
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-label={pick("Kavram haritası", "Concept map")}
        tabIndex={0}
        className="block h-full w-full touch-none cursor-grab focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:cursor-grabbing"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          gesture.current = {
            id: event.pointerId,
            origin: { x: event.clientX, y: event.clientY },
            viewport: view,
            moved: false,
          };
        }}
        onPointerMove={(event) => {
          const current = gesture.current;
          if (!current || event.pointerId !== current.id) return;
          const x = event.clientX - current.origin.x;
          const y = event.clientY - current.origin.y;
          if (!current.moved && Math.hypot(x, y) < 4) return;
          current.moved = true;
          updateView({ ...current.viewport, x: current.viewport.x + x, y: current.viewport.y + y });
        }}
        onPointerUp={(event) => {
          const current = gesture.current;
          if (!current || event.pointerId !== current.id) return;
          gesture.current = null;
          if (current.moved) return;
          const box = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - box.left - view.x) / view.scale;
          const y = (event.clientY - box.top - view.y) / view.scale;
          const node = graph.nodes.findLast((node) =>
            Math.abs(node.x - x) <= NODE_WIDTH / 2 && Math.abs(node.y - y) <= NODE_HEIGHT / 2,
          );
          onSelect(node?.id ?? null);
        }}
        onLostPointerCapture={() => { gesture.current = null; }}
        onKeyDown={(event) => {
          const directions: Record<string, Point> = {
            ArrowLeft: { x: 36, y: 0 }, ArrowRight: { x: -36, y: 0 },
            ArrowUp: { x: 0, y: 36 }, ArrowDown: { x: 0, y: -36 },
          };
          const delta = directions[event.key];
          if (!delta) return;
          event.preventDefault();
          updateView((current) => ({ ...current, x: current.x + delta.x, y: current.y + delta.y }));
        }}
      />
      <div className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-xl border border-rule bg-paper p-1.5 shadow-[var(--shadow-medium)]">
        <Button size="icon-sm" variant="ghost" className="size-8 shadow-none" onClick={() => zoom(1 / 1.2)} aria-label={pick("Uzaklaştır", "Zoom out")}>
          <Minus className="size-4" aria-hidden />
        </Button>
        <span className="min-w-9 text-center text-xs text-ink-3 tabular-nums">{Math.round(view.scale * 100)}%</span>
        <Button size="icon-sm" variant="ghost" className="size-8 shadow-none" onClick={() => zoom(1.2)} aria-label={pick("Yakınlaştır", "Zoom in")}>
          <Plus className="size-4" aria-hidden />
        </Button>
        <Button size="icon-sm" variant="ghost" className="size-8 shadow-none" onClick={() => updateView(fitted)} aria-label={pick("Haritayı sığdır", "Fit map")}>
          <Maximize className="size-3.5" aria-hidden />
        </Button>
      </div>
    </>
  );
}
