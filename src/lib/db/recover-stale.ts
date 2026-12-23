import { db } from "./schema";

// Work lives in memory, so a row still "in progress" from before this page
// loaded belongs to a process that no longer exists and would stay stuck.
const SESSION_STARTED_AT =
  typeof performance !== "undefined" && performance.timeOrigin
    ? Math.floor(performance.timeOrigin)
    : Date.now();

/**
 * Marks interrupted work as failed so the existing retry actions appear.
 * Idempotent; rows written at or after `startedBefore` are left alone.
 * Returns the number of rows changed.
 */
export async function recoverStaleWork(
  reason: string,
  startedBefore: number = SESSION_STARTED_AT,
): Promise<number> {
  return db.transaction(
    "rw",
    [db.sources, db.podcasts, db.podcastBlobs, db.articleAnalyses, db.crossAnalyses],
    async () => {
      const now = Date.now();
      const stale = (row: { updatedAt: number }): boolean => row.updatedAt < startedBefore;
      let changed = 0;

      await db.sources.toCollection().modify((source, ref) => {
        if (!stale(source)) {
          return;
        }
        const ingesting = ["pending", "parsing", "chunking"].includes(source.ingestStatus);
        const embedding =
          source.embeddingStatus === "embedding" || source.embeddingStatus === "queued";
        if (!ingesting && !embedding) return;
        changed += 1;
        ref.value = {
          ...source,
          ...(ingesting ? { ingestStatus: "error", errorMessage: reason } : {}),
          ...(embedding ? { embeddingStatus: "error", embeddingError: reason } : {}),
          updatedAt: now,
        };
      });

      const podcasts = await db.podcasts
        .filter((p) => stale(p) && (p.status === "scripting" || p.status === "synthesizing"))
        .primaryKeys();
      for (const id of podcasts) {
        // The previous audio survives an interrupted re-synthesis.
        const hasAudio = (await db.podcastBlobs.get(id)) !== undefined;
        await db.podcasts.update(id, {
          ...(hasAudio ? { status: "ready" as const } : { status: "error" as const, errorMessage: reason }),
          updatedAt: now,
        });
      }

      // A regeneration keeps the previous result readable instead of hiding it
      // behind an error state.
      const analyses = await db.articleAnalyses
        .filter((a) => stale(a) && a.status === "generating")
        .toArray();
      for (const a of analyses) {
        await db.articleAnalyses.update(a.id, {
          ...(a.payload || a.brief
            ? { status: "draft" as const, fallbackReason: reason }
            : { status: "error" as const, errorMessage: reason }),
          updatedAt: now,
        });
      }

      const comparisons = await db.crossAnalyses
        .filter((c) => stale(c) && c.status === "generating")
        .toArray();
      for (const c of comparisons) {
        await db.crossAnalyses.update(c.id, {
          ...(c.payload
            ? { status: "draft" as const, fallbackReason: reason }
            : { status: "error" as const, errorMessage: reason }),
          updatedAt: now,
        });
      }

      return changed + podcasts.length + analyses.length + comparisons.length;
    },
  );
}
