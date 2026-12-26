import { findChunkForRef } from "@/components/notebook/CitationChip";
import { chunkNumber } from "@/lib/study/chunk-ref";
import { listChunksBySource } from "./chunks";
import { db } from "./schema";
import type { ChunkRecord, SourceRecord } from "./types";

export type SourcePassageQuery = {
  sourceId?: string | undefined;
  /** A chunk id, or the `#3` that cards and quizzes stored before ids were kept. */
  chunkRef?: string | undefined;
  section?: string | undefined;
  /** When the material was made. A number means nothing in newer chunks. */
  madeAt: number;
};

export type SourcePassage = {
  source: SourceRecord;
  chunk?: ChunkRecord;
  /** False when `chunk` is only the start of the section the material names. */
  exact: boolean;
};

/** The chunk a stored reference names, unless the source was split again since. */
export async function findReferencedChunk({ sourceId, chunkRef, madeAt }: SourcePassageQuery): Promise<ChunkRecord | undefined> {
  if (!chunkRef) return undefined;
  const byId = await db.chunks.get(chunkRef);
  if (byId) return !sourceId || byId.sourceId === sourceId ? byId : undefined;
  const number = chunkNumber(chunkRef);
  if (!sourceId || number === undefined) return undefined;
  const byNumber = await db.chunks.where("[sourceId+index]").equals([sourceId, number]).first();
  return byNumber && byNumber.createdAt <= madeAt ? byNumber : undefined;
}

/** What a card or question was made from; null when the source is gone or unknown. */
export async function findSourcePassage(query: SourcePassageQuery): Promise<SourcePassage | null> {
  const chunk = await findReferencedChunk(query);
  const sourceId = query.sourceId ?? chunk?.sourceId;
  const source = sourceId ? await db.sources.get(sourceId) : undefined;
  if (!source) return null;
  if (chunk) return { source, chunk, exact: true };
  const sectionStart = query.section ? findChunkForRef(query.section, await listChunksBySource(source.id)) : null;
  return { source, ...(sectionStart ? { chunk: sectionStart } : {}), exact: false };
}
