import { useLiveQuery } from "dexie-react-hooks";
import { listChunksBySource } from "@/lib/db/chunks";
import { listHighlightsBySource, listHighlightsByWorkspace } from "@/lib/db/highlights";
import { listSources } from "@/lib/db/sources";
import type { SourceRecord } from "@/lib/db/types";
import { placeHighlights, type PlacedHighlight } from "./passages";

/** A source's highlights in document order; undefined while they load. */
export function usePlacedHighlights(sourceId: string | undefined): PlacedHighlight[] | undefined {
  const loaded = useLiveQuery(async () => {
    if (!sourceId) return undefined;
    const [highlights, chunks] = await Promise.all([listHighlightsBySource(sourceId), listChunksBySource(sourceId)]);
    return { sourceId, placed: placeHighlights(highlights, chunks) };
  }, [sourceId]);
  // A live query keeps its last result until the one for the new source arrives.
  return loaded?.sourceId === sourceId ? loaded?.placed : undefined;
}

/** Sources of a workspace that have highlights, the one marked last first; undefined while they load. */
export function useMarkedSources(workspaceId: string | undefined): { source: SourceRecord; count: number }[] | undefined {
  return useLiveQuery(async () => {
    if (!workspaceId) return undefined;
    // Newest highlight first, so the map keeps that order for the sources.
    const [highlights, sources] = await Promise.all([listHighlightsByWorkspace(workspaceId), listSources(workspaceId)]);
    const counts = new Map<string, number>();
    for (const { sourceId } of highlights) counts.set(sourceId, (counts.get(sourceId) ?? 0) + 1);
    return [...counts].flatMap(([id, count]) => {
      const source = sources.find((item) => item.id === id);
      return source ? [{ source, count }] : [];
    });
  }, [workspaceId]);
}
