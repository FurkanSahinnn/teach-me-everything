"use client";

import { ArrowUpRight, BookOpen } from "lucide-react";
import Link from "next/link";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useChunksByIds } from "@/lib/db/hooks";
import type {
  ConceptEdgeKind,
  ConceptEdgeRecord,
  ConceptKind,
  ConceptRecord,
} from "@/lib/concepts/types";
import {
  groupNeighborsByKind,
  type LayoutLink,
} from "@/lib/concepts/layout";
import { cn } from "@/lib/utils/cn";

const KIND_LABEL_TR: Record<ConceptKind, string> = {
  concept: "Kavram",
  term: "Terim",
  person: "Kişi",
  place: "Yer",
  method: "Yöntem",
  event: "Olay",
  work: "Eser",
};
const KIND_LABEL_EN: Record<ConceptKind, string> = {
  concept: "Concept",
  term: "Term",
  person: "Person",
  place: "Place",
  method: "Method",
  event: "Event",
  work: "Work",
};

const EDGE_LABEL_TR: Record<ConceptEdgeKind, string> = {
  "is-a": "Sınıflandırma",
  "part-of": "Parça ve bütün",
  related: "İlişkili",
  "depends-on": "Bağımlılıklar",
};
const EDGE_LABEL_EN: Record<ConceptEdgeKind, string> = {
  "is-a": "Classification",
  "part-of": "Part and whole",
  related: "Related",
  "depends-on": "Dependencies",
};

export type InspectorRow = {
  kind: ConceptEdgeKind;
  neighbors: { id: string; label: string }[];
};

/**
 * Pure helper — given a selected concept id and the full graph, return the
 * neighbour rows the inspector renders. Tests pin this without rendering.
 */
export function inspectorRows(
  selectedId: string,
  concepts: ConceptRecord[],
  edges: ConceptEdgeRecord[],
): InspectorRow[] {
  const labelById = new Map(concepts.map((c) => [c.id, c.label]));
  const links: LayoutLink[] = edges.map((e) => ({
    source: e.fromId,
    target: e.toId,
    kind: e.kind,
  }));
  const grouped = groupNeighborsByKind(selectedId, links);
  const out: InspectorRow[] = [];
  for (const [kind, neighborIds] of grouped) {
    out.push({
      kind,
      neighbors: neighborIds.map((id) => ({
        id,
        label: labelById.get(id) ?? id,
      })),
    });
  }
  return out;
}

type Props = {
  concept: ConceptRecord | null;
  concepts: ConceptRecord[];
  edges: ConceptEdgeRecord[];
  onSelect: (id: string | null) => void;
};

export function ConceptInspector({
  concept,
  concepts,
  edges,
  onSelect,
}: Props) {
  const pick = useLocalePick();
  // Hooks must run unconditionally — pass an empty list when no concept is
  // selected so React keeps the same hook order across renders.
  const chunkRefs = concept?.chunkRefs ?? [];
  const chunks = useChunksByIds(chunkRefs);

  if (!concept) {
    return (
      <p className="p-5 text-sm leading-6 text-ink-3">
        {pick(
          "Tanımını, bağlantılarını ve alıntılarını görmek için bir kavram seç.",
          "Select a concept to see its definition, connections, and excerpts.",
        )}
      </p>
    );
  }

  const rows = inspectorRows(concept.id, concepts, edges);
  const kindLabel = pick(
    KIND_LABEL_TR[concept.kind],
    KIND_LABEL_EN[concept.kind],
  );

  return (
    <div className="flex min-w-0 flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-rule-soft px-4 py-4">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-accent-ink">
            {kindLabel}
          </div>
          <h3 className="mt-1 font-serif text-[1.45rem] leading-tight break-words text-ink">
            {concept.label}
          </h3>
        </div>
      </header>

      <div className="space-y-5 px-4 py-4">
        {concept.definition ? (
          <p className="text-[13.5px] leading-[1.6] text-ink-2">
            {concept.definition}
          </p>
        ) : null}

        {rows.length > 0 ? (
          <section className="space-y-3">
            <h4 className="text-sm font-semibold text-ink">
              {pick("İlişkiler", "Relations")}
            </h4>
            {rows.map((row) => (
              <div key={row.kind}>
                <div className="mb-1.5 text-xs text-ink-3">
                  {pick(EDGE_LABEL_TR[row.kind], EDGE_LABEL_EN[row.kind])}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {row.neighbors.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => onSelect(n.id)}
                      className={cn(
                        "min-h-8 rounded-lg border border-rule bg-paper-2 px-2.5 py-1 text-xs text-ink-2 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent",
                      )}
                    >
                      {n.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        ) : null}

        {chunkRefs.length > 0 ? (
          <section className="space-y-2">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <BookOpen className="size-4 text-accent" aria-hidden /> {pick("Kaynak alıntıları", "Source excerpts")}
            </h4>
            {chunks && chunks.length > 0 ? (
              <div className="space-y-2">
                {chunks.slice(0, 5).map((c) => (
                  <div
                    key={c.id}
                    className="rounded-md border border-rule-soft bg-paper-2 px-3 py-2"
                  >
                    {c.section ? (
                      <div className="text-xs font-medium text-ink-3">
                        {c.section}
                      </div>
                    ) : null}
                    <p className="mt-1 line-clamp-3 text-[12.5px] leading-[1.5] text-ink-2">
                      {c.text}
                    </p>
                    <Link href={`/w/${concept.workspaceId}/read/${c.sourceId}?chunk=${encodeURIComponent(c.id)}`} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent-ink underline underline-offset-3">
                      {pick("Kaynağı aç", "Open source")} <ArrowUpRight className="size-3" aria-hidden />
                    </Link>
                  </div>
                ))}
              </div>
            ) : chunks ? (
              <div className="text-[12px] text-ink-4">
                {pick(
                  "Bu alıntı artık kaynakta bulunamıyor.",
                  "Cited chunks not found in this source (re-extract?).",
                )}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
