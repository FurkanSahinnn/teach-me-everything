import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import type { ChunkRecord } from "@/lib/db/types";
import { deriveEmbedStatus, planReembed, runReembed } from "./reembed";
import { embedSourceChunks } from "./embed";

vi.mock("./embed", () => ({ embedSourceChunks: vi.fn() }));

describe("runReembed concurrent changes", () => {
  it("does not attach old vectors or mark replacement chunks ready", async () => {
    await db.chunks.clear();
    await db.sources.clear();
    await db.sources.put({ id: "src_1", workspaceId: "ws_1", type: "txt", title: "Source",
      createdAt: 1, updatedAt: 1, ingestStatus: "ready", embeddingStatus: "missing" });
    await addChunk({ id: "old", text: "before" });
    vi.mocked(embedSourceChunks).mockImplementation(() => ({
      cancel: () => {},
      promise: (async () => {
        await db.chunks.delete("old");
        await addChunk({ id: "new", text: "after" });
        return { model: "text-embedding-3-small", providerId: "openai" as const, dim: 1536,
          embeddings: [{ id: "old", vector: new Float32Array(1536) }] };
      })(),
    }));
    const result = await runReembed({ scope: { kind: "source", sourceId: "src_1" },
      apiKey: "fixture", presetId: "openai-3-small" }).promise;
    expect(result.done).toBe(0);
    expect((await db.sources.get("src_1"))?.embeddingStatus).toBe("missing");
    expect((await db.chunks.get("new"))?.embedding).toBeUndefined();
  });
});

describe("runReembed partial changes", () => {
  it("keeps the vectors of untouched chunks and skips only changed or deleted ones", async () => {
    await db.chunks.clear();
    await db.sources.clear();
    const row = { workspaceId: "ws_1", type: "txt" as const, title: "S", createdAt: 1,
      updatedAt: 1, ingestStatus: "ready" as const, embeddingStatus: "missing" as const };
    await db.sources.bulkPut(["src_ok", "src_edit", "src_gone"].map((id) => ({ ...row, id })));
    await addChunk({ id: "ok", sourceId: "src_ok" });
    await addChunk({ id: "kept", sourceId: "src_edit" });
    await addChunk({ id: "edited", sourceId: "src_edit", index: 1 });
    await addChunk({ id: "gone", sourceId: "src_gone" });
    vi.mocked(embedSourceChunks).mockImplementation((input) => ({
      cancel: () => {},
      promise: (async () => {
        await db.chunks.update("edited", { text: "rewritten" });
        await db.chunks.delete("gone");
        await db.sources.delete("src_gone");
        return { model: "text-embedding-3-small", providerId: "openai" as const, dim: 1536,
          embeddings: input.chunks.map((c) => ({ id: c.id, vector: new Float32Array(1536) })) };
      })(),
    }));
    const result = await runReembed({ scope: { kind: "workspace", workspaceId: "ws_1" },
      apiKey: "fixture", presetId: "openai-3-small" }).promise;
    expect(result).toEqual({ done: 2, total: 4 });
    expect((await db.chunks.get("ok"))?.embedding).toBeDefined();
    expect((await db.chunks.get("kept"))?.embedding).toBeDefined();
    expect((await db.chunks.get("edited"))?.embedding).toBeUndefined();
    expect(await db.chunks.get("gone")).toBeUndefined();
    expect((await db.sources.get("src_ok"))?.embeddingStatus).toBe("ready");
    expect((await db.sources.get("src_edit"))?.embeddingStatus).toBe("missing");
    expect(await db.sources.get("src_gone")).toBeUndefined();
  });
});

// Insert a ChunkRecord without leaking explicit `undefined` fields, which
// would trip exactOptionalPropertyTypes. Optional embedding fields are only
// set when supplied so legacy/missing-embedding paths can be exercised.
async function addChunk(
  partial: Partial<ChunkRecord> & { id: string },
): Promise<void> {
  const rec: ChunkRecord = {
    id: partial.id,
    sourceId: partial.sourceId ?? "src_1",
    workspaceId: partial.workspaceId ?? "ws_1",
    index: partial.index ?? 0,
    text: partial.text ?? "hello",
    tokenCount: partial.tokenCount ?? 100,
    createdAt: partial.createdAt ?? Date.now(),
    ...(partial.embedding !== undefined ? { embedding: partial.embedding } : {}),
    ...(partial.embeddingDim !== undefined
      ? { embeddingDim: partial.embeddingDim }
      : {}),
    ...(partial.embeddingModel !== undefined
      ? { embeddingModel: partial.embeddingModel }
      : {}),
    ...(partial.embeddingProvider !== undefined
      ? { embeddingProvider: partial.embeddingProvider }
      : {}),
  };
  await db.chunks.add(rec);
}

describe("runReembed cancel", () => {
  it("restores the source so its old vectors stay usable", async () => {
    await db.chunks.clear();
    await db.sources.clear();
    await db.sources.put({ id: "src_1", workspaceId: "ws_1", type: "txt", title: "Source",
      createdAt: 1, updatedAt: 1, ingestStatus: "ready", embeddingStatus: "ready",
      embeddingProvider: "voyage", embeddingModel: "voyage-3" });
    await addChunk({ id: "old", embedding: new Float32Array(1024), embeddingModel: "voyage-3" });
    let started = (): void => {};
    const running = new Promise<void>((resolve) => { started = resolve; });
    vi.mocked(embedSourceChunks).mockImplementation(() => {
      let reject: (error: Error) => void = () => {};
      const promise = new Promise<never>((_resolve, r) => { reject = r; });
      started();
      return { promise, cancel: () => reject(new Error("cancelled")) };
    });
    const handle = runReembed({ scope: { kind: "source", sourceId: "src_1" },
      apiKey: "fixture", presetId: "openai-3-small" });
    await running;
    handle.cancel();
    expect(await handle.promise).toEqual({ done: 0, total: 1, cancelled: true });
    const source = await db.sources.get("src_1");
    expect(source).toMatchObject({ embeddingStatus: "ready", embeddingProvider: "voyage", embeddingModel: "voyage-3" });
    expect(source?.embeddingError).toBeUndefined();
  });

  it("keeps what the user changed while it was running", async () => {
    await db.chunks.clear();
    await db.sources.clear();
    const row = { workspaceId: "ws_1", type: "txt" as const, createdAt: 1, updatedAt: 1,
      ingestStatus: "ready" as const, embeddingStatus: "ready" as const };
    await db.sources.bulkPut([{ ...row, id: "src_1", title: "Old" }, { ...row, id: "src_2", title: "Gone" }]);
    await addChunk({ id: "a" });
    await addChunk({ id: "b", sourceId: "src_2" });
    let started = (): void => {};
    const running = new Promise<void>((resolve) => { started = resolve; });
    vi.mocked(embedSourceChunks).mockImplementation(() => {
      let reject: (error: Error) => void = () => {};
      const promise = new Promise<never>((_resolve, r) => { reject = r; });
      started();
      return { promise, cancel: () => reject(new Error("cancelled")) };
    });
    const handle = runReembed({ scope: { kind: "workspace", workspaceId: "ws_1" },
      apiKey: "fixture", presetId: "openai-3-small" });
    await running;
    await db.sources.update("src_1", { title: "Renamed" });
    await db.sources.delete("src_2");
    handle.cancel();
    await handle.promise;
    expect(await db.sources.get("src_1")).toMatchObject({ title: "Renamed", embeddingStatus: "ready" });
    expect(await db.sources.get("src_2")).toBeUndefined();
  });
});

describe("planReembed", () => {
  beforeEach(async () => {
    await db.chunks.clear();
  });

  it("counts dim mismatches against the target preset", async () => {
    for (let i = 0; i < 3; i += 1) {
      await addChunk({
        id: `match_${i}`,
        index: i,
        embedding: new Float32Array(1536),
        embeddingDim: 1536,
        embeddingModel: "text-embedding-3-small",
      });
    }
    for (let i = 0; i < 2; i += 1) {
      await addChunk({
        id: `mismatch_${i}`,
        index: 3 + i,
        embedding: new Float32Array(1024),
        embeddingDim: 1024,
        embeddingModel: "voyage-3",
      });
    }

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.totalChunks).toBe(5);
    expect(plan.toReembed).toBe(2);
    expect(plan.targetDim).toBe(1536);
  });

  it("reports zero when every chunk already matches the target dim", async () => {
    for (let i = 0; i < 4; i += 1) {
      await addChunk({
        id: `ok_${i}`,
        index: i,
        embedding: new Float32Array(1536),
        embeddingDim: 1536,
      });
    }

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.toReembed).toBe(0);
  });

  it("falls back to embedding.length when embeddingDim is unset", async () => {
    // Legacy v6 chunk: embedding present but embeddingDim never persisted.
    await addChunk({
      id: "legacy_1",
      embedding: new Float32Array(1536),
    });

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.toReembed).toBe(0);
  });

  it("counts chunks with no embedding as needing reembedding", async () => {
    for (let i = 0; i < 3; i += 1) {
      await addChunk({ id: `empty_${i}`, index: i });
    }

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.toReembed).toBe(3);
  });

  it("estimates cost as tokens × per-million price", async () => {
    await addChunk({ id: "cost_1", tokenCount: 1000 });

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.estTokens).toBe(1000);
    // openai-3-small input price is $0.02 per 1M tokens → 1000 tokens = $0.00002
    expect(plan.estCostUsd).toBeCloseTo(0.00002, 8);
  });

  it("reports embeddedCount as chunks carrying any embedding metadata", async () => {
    await addChunk({
      id: "emb_0",
      index: 0,
      embedding: new Float32Array(1536),
      embeddingDim: 1536,
      embeddingModel: "text-embedding-3-small",
    });
    await addChunk({
      id: "emb_1",
      index: 1,
      embedding: new Float32Array(1024),
      embeddingDim: 1024,
    });
    await addChunk({ id: "bare_0", index: 2 });
    await addChunk({ id: "bare_1", index: 3 });

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.totalChunks).toBe(4);
    expect(plan.embeddedCount).toBe(2);
  });

  it("treats a vector-stripped chunk that still has dim metadata as embedded", async () => {
    // embeddingDim present but no vector — mirrors a partially-cleared legacy
    // row. embeddedCount must still see it so a "delete embeddings" affordance
    // stays enabled to clean it up.
    await addChunk({ id: "dim_only", embeddingDim: 1536 });

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.embeddedCount).toBe(1);
  });

  it("reports embeddedCount 0 for a workspace with only bare chunks", async () => {
    await addChunk({ id: "b0", index: 0 });
    await addChunk({ id: "b1", index: 1 });

    const plan = await planReembed(
      { kind: "workspace", workspaceId: "ws_1" },
      "openai-3-small",
    );

    expect(plan.totalChunks).toBe(2);
    expect(plan.embeddedCount).toBe(0);
    expect(plan.toReembed).toBe(2);
  });
});

describe("deriveEmbedStatus", () => {
  it("is consistent for an empty workspace", () => {
    expect(deriveEmbedStatus(0, 0, 0)).toBe("consistent");
  });

  it("is not-embedded when chunks exist but none carry embeddings", () => {
    expect(deriveEmbedStatus(5, 0, 5)).toBe("not-embedded");
  });

  it("is mismatch when some are embedded and some need reembedding", () => {
    expect(deriveEmbedStatus(5, 5, 2)).toBe("mismatch");
    expect(deriveEmbedStatus(5, 3, 2)).toBe("mismatch");
  });

  it("is consistent when every chunk is embedded on the target model", () => {
    expect(deriveEmbedStatus(5, 5, 0)).toBe("consistent");
  });

  it("prefers not-embedded over mismatch when embeddedCount is 0", () => {
    // embedded === 0 with total > 0 must read as "not embedded", never as a
    // model mismatch, even though toReembed equals total.
    expect(deriveEmbedStatus(3, 0, 3)).toBe("not-embedded");
  });
});
