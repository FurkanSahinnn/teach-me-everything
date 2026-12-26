type ChunkLike = { id: string; index: number; section?: string | undefined };

/**
 * The passage number in a model's reference. Prompts label passages `#3`, and
 * models answer with `#3`, `chunk 3` or `#3 · Methods`. A number inside other
 * text (a section title, an id) is not a reference.
 */
export function chunkNumber(ref: string | undefined): number | undefined {
  const match = ref ? /#\s*(\d+)/.exec(ref) ?? /^\s*(?:chunk\s+)?(\d+)\s*$/i.exec(ref) : null;
  return match ? Number(match[1]) : undefined;
}

/**
 * The passage a model's `sourceChunkId` names. Numbers count per source, so
 * among passages of several sources a shared number says nothing.
 */
export function resolveChunkRef<T extends ChunkLike>(ref: string | undefined, chunks: readonly T[]): T | undefined {
  if (!ref) return undefined;
  const byId = chunks.find((chunk) => chunk.id === ref);
  if (byId) return byId;
  const number = chunkNumber(ref);
  const matches = number === undefined ? [] : chunks.filter((chunk) => chunk.index === number);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Replaces the passage numbers in generated material with real passage ids. */
export function linkToChunks<T extends { sourceChunkId?: string | undefined; sourceSection?: string | undefined }>(
  items: readonly T[],
  chunks: readonly ChunkLike[],
): T[] {
  return items.map((item) => {
    const chunk = resolveChunkRef(item.sourceChunkId, chunks);
    const next = { ...item };
    delete next.sourceChunkId;
    if (!chunk) return next;
    const section = item.sourceSection ?? chunk.section;
    return { ...next, sourceChunkId: chunk.id, ...(section ? { sourceSection: section } : {}) };
  });
}
