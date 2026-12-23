import { normalizeSearch } from "@/lib/utils/normalize-search";
import { db } from "./schema";
import type { ChunkRecord } from "./types";
import { archivedWorkspaceIds } from "./workspaces";

export type SearchResultKind =
  | "workspace"
  | "source"
  | "highlight"
  | "flashcard"
  | "chunk"
  | "note";

export interface SearchResult {
  kind: SearchResultKind;
  id: string;
  workspaceId?: string | undefined;
  title: string;
  subtitle?: string | undefined;
  snippet?: string | undefined;
  href: string;
}

export type SearchOptions = {
  limit?: number;
  perGroupLimit?: number;
};

const KIND_ORDER: Record<SearchResultKind, number> = {
  workspace: 0,
  source: 1,
  note: 2,
  flashcard: 3,
  highlight: 4,
  chunk: 5,
};

// Rows are read in batches so a large library never sits in memory at once and
// the UI gets a turn between reads.
const CHUNK_BATCH = 500;

const matches = (q: string, ...values: (string | undefined)[]): boolean =>
  values.some((value) => value !== undefined && normalizeSearch(value).includes(q));

async function searchChunks(q: string, max: number, hidden: Set<string>): Promise<ChunkRecord[]> {
  const found: ChunkRecord[] = [];
  let after = "";
  while (found.length < max) {
    const batch = await db.chunks.where(":id").above(after).limit(CHUNK_BATCH).toArray();
    for (const chunk of batch) {
      if (!hidden.has(chunk.workspaceId) && matches(q, chunk.text)) found.push(chunk);
    }
    if (batch.length < CHUNK_BATCH) break;
    after = batch[batch.length - 1]!.id;
  }
  return found.slice(0, max);
}

function makeSnippet(text: string, q: string, radius = 60): string {
  // Folding keeps the length of composed text, so the offset carries over.
  const haystack = normalizeSearch(text);
  const idx = haystack.indexOf(q);
  if (idx < 0) return text.slice(0, radius * 2).trim();
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + q.length + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

export async function searchAll(
  query: string,
  opts: SearchOptions = {},
): Promise<SearchResult[]> {
  const q = normalizeSearch(query);
  if (q.length === 0) return [];

  const limit = opts.limit ?? 30;
  const perGroup = opts.perGroupLimit ?? 6;

  // Filtered before each limit, so archived rows never take a result's place.
  const hidden = new Set(await archivedWorkspaceIds());
  const visible = (row: { workspaceId: string }): boolean => !hidden.has(row.workspaceId);

  const [workspaces, sources, highlights, flashcards, chunks, notes] =
    await Promise.all([
      db.workspaces
        .filter(
          (w) => w.archivedAt === null && matches(q, w.name, w.nameEn, w.goal, w.goalEn),
        )
        .limit(perGroup)
        .toArray(),
      db.sources
        .filter((src) => visible(src) && matches(q, src.title, src.titleEn, src.author))
        .limit(perGroup)
        .toArray(),
      db.highlights
        .filter((h) => visible(h) && matches(q, h.text))
        .limit(perGroup)
        .toArray(),
      db.flashcards
        .filter((c) => visible(c) && matches(q, c.question, c.questionEn, c.answer, c.answerEn))
        .limit(perGroup)
        .toArray(),
      searchChunks(q, perGroup, hidden),
      db.notes
        .filter((n) => visible(n) && matches(q, n.title, n.content))
        .limit(perGroup)
        .toArray(),
    ]);

  const results: SearchResult[] = [];

  for (const w of workspaces) {
    results.push({
      kind: "workspace",
      id: w.id,
      workspaceId: w.id,
      title: w.name,
      subtitle: w.goal,
      href: `/w/${w.id}`,
    });
  }

  for (const s of sources) {
    results.push({
      kind: "source",
      id: s.id,
      workspaceId: s.workspaceId,
      title: s.title,
      subtitle: s.author,
      href: `/w/${s.workspaceId}/read/${s.id}`,
    });
  }

  for (const c of flashcards) {
    results.push({
      kind: "flashcard",
      id: c.id,
      workspaceId: c.workspaceId,
      title: c.question,
      subtitle: c.answer,
      snippet: makeSnippet(`${c.question} — ${c.answer}`, q),
      href: `/w/${c.workspaceId}/cards?card=${c.id}`,
    });
  }

  for (const h of highlights) {
    results.push({
      kind: "highlight",
      id: h.id,
      workspaceId: h.workspaceId,
      title: h.text.slice(0, 80),
      subtitle: h.userNote,
      snippet: makeSnippet(h.text, q),
      href: h.chunkId
        ? `/w/${h.workspaceId}/read/${h.sourceId}?chunk=${h.chunkId}`
        : `/w/${h.workspaceId}/read/${h.sourceId}`,
    });
  }

  for (const ck of chunks) {
    results.push({
      kind: "chunk",
      id: ck.id,
      workspaceId: ck.workspaceId,
      title: ck.section ?? `Chunk ${ck.index + 1}`,
      snippet: makeSnippet(ck.text, q),
      href: `/w/${ck.workspaceId}/read/${ck.sourceId}?chunk=${ck.id}`,
    });
  }

  for (const n of notes) {
    results.push({
      kind: "note",
      id: n.id,
      workspaceId: n.workspaceId,
      title: n.title,
      snippet: makeSnippet(n.content, q),
      href: `/w/${n.workspaceId}/notes?id=${n.id}`,
    });
  }

  results.sort((a, b) => {
    const orderDelta = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    if (orderDelta !== 0) return orderDelta;
    return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
  });

  return results.slice(0, limit);
}
