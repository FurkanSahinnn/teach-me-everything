import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAnalysis } from "./article-analyses";
import { createCrossAnalysis } from "./cross-analyses";
import { createPodcast, setPodcastBlob } from "./podcasts";
import { recoverStaleWork } from "./recover-stale";
import { db } from "./schema";
import { createSource } from "./sources";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

const model = { extract: "m", synthesize: "m", critique: "m" };

async function seedInProgress(): Promise<void> {
  await createSource({ id: "parsing", workspaceId: "w", type: "pdf", title: "a", ingestStatus: "parsing" });
  await createSource({
    id: "embedding", workspaceId: "w", type: "pdf", title: "b",
    ingestStatus: "ready", embeddingStatus: "embedding",
  });
  await createSource({
    id: "done", workspaceId: "w", type: "pdf", title: "c",
    ingestStatus: "ready", embeddingStatus: "ready",
  });
  await createPodcast({
    workspaceId: "w", title: "p", locale: "en", sourceIds: [], segments: [], chapters: [],
    voices: [], modelId: "m", generationPromptVersion: "1", status: "synthesizing",
  });
  await createAnalysis({
    workspaceId: "w", sourceId: "done", title: "a", targetLang: "en", modelSnapshot: model,
  });
  await createCrossAnalysis({
    workspaceId: "w", title: "x", targetLang: "en", analysisIds: [], papers: [],
    modelSnapshot: { contradiction: "m", synthesis: "m" },
  });
}

const snapshot = async () => ({
  parsing: await db.sources.get("parsing"),
  embedding: await db.sources.get("embedding"),
  done: await db.sources.get("done"),
  podcast: (await db.podcasts.toArray())[0],
  analysis: (await db.articleAnalyses.toArray())[0],
  cross: (await db.crossAnalyses.toArray())[0],
});

describe("recoverStaleWork", () => {
  it("marks rows left in progress by an earlier process as failed", async () => {
    await seedInProgress();
    const later = Date.now() + 1000;
    expect(await recoverStaleWork("interrupted", later)).toBe(5);

    const rows = await snapshot();
    expect(rows.parsing).toMatchObject({ ingestStatus: "error", errorMessage: "interrupted" });
    expect(rows.embedding).toMatchObject({
      ingestStatus: "ready", embeddingStatus: "error", embeddingError: "interrupted",
    });
    expect(rows.done).toMatchObject({ ingestStatus: "ready", embeddingStatus: "ready" });
    expect(rows.podcast).toMatchObject({ status: "error", errorMessage: "interrupted" });
    expect(rows.analysis).toMatchObject({ status: "error", errorMessage: "interrupted" });
    expect(rows.cross).toMatchObject({ status: "error", errorMessage: "interrupted" });

    expect(await recoverStaleWork("interrupted", later)).toBe(0);
  });

  it("never touches work started in the current session", async () => {
    await seedInProgress();
    expect(await recoverStaleWork("interrupted")).toBe(0);
    expect((await snapshot()).parsing?.ingestStatus).toBe("parsing");
  });

  it("keeps a podcast playable when only its re-synthesis was interrupted", async () => {
    await seedInProgress();
    const podcast = (await db.podcasts.toArray())[0]!;
    await setPodcastBlob(podcast.id, new Blob(["old audio"]), "audio/wav");
    await recoverStaleWork("interrupted", Date.now() + 1000);
    expect((await snapshot()).podcast?.status).toBe("ready");
  });

  it("keeps an earlier result readable when a regeneration was interrupted", async () => {
    await seedInProgress();
    const analysis = (await db.articleAnalyses.toArray())[0]!;
    await db.articleAnalyses.update(analysis.id, { payload: { tldr: "old" } as never });
    await recoverStaleWork("interrupted", Date.now() + 1000);
    expect(await db.articleAnalyses.get(analysis.id)).toMatchObject({
      status: "draft", fallbackReason: "interrupted",
    });
  });

  it("keeps the saved part of an interrupted comparison readable", async () => {
    await seedInProgress();
    const cross = (await db.crossAnalyses.toArray())[0]!;
    await db.crossAnalyses.update(cross.id, { payload: { missing: ["synthesis"] } as never });
    await recoverStaleWork("interrupted", Date.now() + 1000);
    expect(await db.crossAnalyses.get(cross.id)).toMatchObject({
      status: "draft", fallbackReason: "interrupted",
    });
  });
});
