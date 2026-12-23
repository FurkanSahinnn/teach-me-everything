// Plan + run reembedding for a workspace or single source. Plan is read-only
// (cost preview); run reuses embed-worker via embedSourceChunks under the
// hood and writes setChunkEmbedding with the 3.3.D opts so embeddingDim and
// embeddingProvider stay aligned.
//
// Cancel only takes effect before the vectors are written (one transaction), so
// a cancelled run leaves every source exactly as it was.

import {
  EMBED_PRESETS,
  type EmbedPreset,
  type EmbedPresetId,
} from "@/lib/ai/providers/embed-presets";
import type { ProviderId } from "@/lib/ai/providers/types";
import { computeCostUsd } from "@/lib/ai/pricing";
import { setChunkEmbedding } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import { setEmbeddingStatus } from "@/lib/db/sources";
import type { ChunkRecord } from "@/lib/db/types";
import { embedSourceChunks } from "./embed";

export type ReembedScope =
  | { kind: "workspace"; workspaceId: string }
  | { kind: "source"; sourceId: string };

export type ReembedPlan = {
  totalChunks: number;
  toReembed: number;
  // Chunks that currently carry any embedding metadata (vector / model / dim /
  // provider). 0 with totalChunks > 0 means the workspace has been wiped or
  // never embedded — distinct from "all on a different model", which the bare
  // toReembed count can't express on its own.
  embeddedCount: number;
  estTokens: number;
  estCostUsd: number;
  targetPresetId: EmbedPresetId;
  targetDim: number;
};

const PRESET_TO_PROVIDER: Record<EmbedPresetId, ProviderId> = {
  "openai-3-small": "openai",
  "openai-3-large": "openai",
  "openrouter-3-small": "openrouter",
  "openrouter-3-large": "openrouter",
  "voyage-3": "voyage",
  "voyage-3-large": "voyage",
  "gemini-embed-2": "google-gemini",
  "gemini-004": "google-gemini",
  "gemini-001": "google-gemini",
  "cohere-multilingual": "cohere",
  "jina-v3": "jina",
  "mistral-embed": "mistral",
  "hf-bge-m3": "huggingface",
  "hf-e5-multilingual": "huggingface",
  "ollama-nomic": "ollama",
  "ollama-mxbai": "ollama",
  "ollama-bge-m3": "ollama",
  "ollama-qwen3-embed": "ollama",
  "ollama-embeddinggemma-2": "ollama",
  "ollama-embeddinggemma": "ollama",
  "ollama-minilm": "ollama",
  "ollama-snowflake-arctic-embed2": "ollama",
  "local-qwen3-0.6b": "local-embed",
  "local-embeddinggemma-2": "local-embed",
  "local-embeddinggemma-300m": "local-embed",
  "local-minilm-multilingual": "local-embed",
  "local-minilm-l6": "local-embed",
  "local-bge-m3": "local-embed",
  "local-e5-multilingual-small": "local-embed",
  "local-e5-multilingual-base": "local-embed",
  "local-e5-multilingual-large": "local-embed",
  "local-arctic-embed-m-v2": "local-embed",
};

export function presetToProviderId(presetId: EmbedPresetId): ProviderId {
  return PRESET_TO_PROVIDER[presetId];
}

// Display category for an embedding-consistency row, derived from a probe.
// "not-embedded" is distinct from "mismatch": the former means the workspace
// has chunks but zero carry embedding metadata (wiped or never embedded),
// the latter means some are embedded on a model that doesn't match the probe.
export type EmbedRowStatus = "consistent" | "not-embedded" | "mismatch";

export function deriveEmbedStatus(
  totalChunks: number,
  embeddedCount: number,
  toReembed: number,
): EmbedRowStatus {
  if (totalChunks === 0) return "consistent";
  if (embeddedCount === 0) return "not-embedded";
  if (toReembed > 0) return "mismatch";
  return "consistent";
}

export function resolvePresetDim(preset: EmbedPreset): number {
  // Matryoshka models (Jina v3) advertise multiple valid dims; default to the
  // largest so retrieval quality is not silently downgraded.
  if (Array.isArray(preset.dim)) {
    const last = preset.dim[preset.dim.length - 1];
    return last ?? 0;
  }
  return preset.dim;
}

function chunkEffectiveDim(chunk: ChunkRecord): number | undefined {
  if (typeof chunk.embeddingDim === "number") return chunk.embeddingDim;
  if (chunk.embedding) return chunk.embedding.length;
  return undefined;
}

// "Embedded" for display/teardown purposes = carries any embedding metadata.
// Kept identical to the predicate pruneEmbeddings clears on, so an EmbedSection
// "delete embedding" affordance gated on embeddedCount > 0 is enabled exactly
// when there is something for the prune to remove.
function hasAnyEmbedding(chunk: ChunkRecord): boolean {
  return (
    chunk.embedding !== undefined ||
    chunk.embeddingModel !== undefined ||
    chunk.embeddingDim !== undefined ||
    chunk.embeddingProvider !== undefined
  );
}

function matchesTargetDim(
  preset: EmbedPreset,
  chunkDim: number | undefined,
): boolean {
  if (chunkDim == null) return false;
  if (Array.isArray(preset.dim)) return preset.dim.includes(chunkDim);
  return preset.dim === chunkDim;
}

function matchesTargetPreset(
  preset: EmbedPreset,
  chunk: ChunkRecord,
): boolean {
  const chunkDim = chunkEffectiveDim(chunk);
  if (!matchesTargetDim(preset, chunkDim)) return false;
  if (chunk.embeddingModel && chunk.embeddingModel !== preset.model) {
    return false;
  }
  return true;
}

async function readChunksForScope(scope: ReembedScope): Promise<ChunkRecord[]> {
  if (scope.kind === "workspace") {
    return db.chunks.where("workspaceId").equals(scope.workspaceId).toArray();
  }
  return db.chunks.where("sourceId").equals(scope.sourceId).toArray();
}

export async function planReembed(
  scope: ReembedScope,
  targetPresetId: EmbedPresetId,
): Promise<ReembedPlan> {
  const preset = EMBED_PRESETS[targetPresetId];
  const targetDim = resolvePresetDim(preset);
  const chunks = await readChunksForScope(scope);
  let toReembed = 0;
  let estTokens = 0;
  let embeddedCount = 0;
  for (const c of chunks) {
    if (hasAnyEmbedding(c)) embeddedCount += 1;
    if (!matchesTargetPreset(preset, c)) {
      toReembed += 1;
      estTokens += c.tokenCount ?? 0;
    }
  }
  const estCostUsd = computeCostUsd(preset.model, {
    input_tokens: estTokens,
  });
  return {
    totalChunks: chunks.length,
    toReembed,
    embeddedCount,
    estTokens,
    estCostUsd,
    targetPresetId,
    targetDim,
  };
}

export type ReembedResult = { done: number; total: number; cancelled?: true };

export type ReembedHandle = {
  promise: Promise<ReembedResult>;
  cancel: () => void;
};

export type RunReembedArgs = {
  scope: ReembedScope;
  apiKey: string;
  presetId: EmbedPresetId;
  onProgress?: (p: { done: number; total: number }) => void;
};

export function runReembed(args: RunReembedArgs): ReembedHandle {
  let cancelled = false;
  let cancelEmbed: (() => void) | null = null;

  const promise = (async (): Promise<ReembedResult> => {
    const preset = EMBED_PRESETS[args.presetId];
    const providerId = PRESET_TO_PROVIDER[args.presetId];
    const targetDim = resolvePresetDim(preset);
    const chunks = await readChunksForScope(args.scope);
    if (cancelled) return { done: 0, total: 0, cancelled: true };

    const toReembed = chunks.filter((c) => !matchesTargetPreset(preset, c));

    if (toReembed.length === 0) {
      return { done: 0, total: 0 };
    }

    const sourceIds = Array.from(new Set(toReembed.map((c) => c.sourceId)));
    const before = (await db.sources.bulkGet(sourceIds)).filter((s) => s !== undefined);
    // The old vectors are untouched at this point, so only the status goes back;
    // renames and deletes made meanwhile stay.
    const restore = async (): Promise<ReembedResult> => {
      await db.transaction("rw", db.sources, async () => {
        for (const s of before) {
          await db.sources.update(s.id, {
            embeddingStatus: s.embeddingStatus,
            embeddingProvider: s.embeddingProvider,
            embeddingModel: s.embeddingModel,
            embeddingError: s.embeddingError,
          });
        }
      });
      return { done: 0, total: toReembed.length, cancelled: true };
    };
    for (const sourceId of sourceIds) {
      await setEmbeddingStatus(sourceId, "embedding", {
        provider: String(providerId),
        model: preset.model,
      });
    }
    if (cancelled) return restore();

    const handle = embedSourceChunks({
      apiKey: args.apiKey,
      providerId,
      model: preset.model,
      chunks: toReembed.map((c) => ({ id: c.id, text: c.text })),
      ...(args.onProgress ? { onProgress: args.onProgress } : {}),
    });
    cancelEmbed = handle.cancel;

    let result;
    try {
      result = await handle.promise;
    } catch (err) {
      if (cancelled) return restore();
      for (const sourceId of sourceIds) {
        await setEmbeddingStatus(sourceId, "error", {
          provider: String(providerId),
          model: preset.model,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
      throw err;
    }
    if (cancelled) return restore();

    const dim = result.dim || targetDim;
    let written = 0;
    await db.transaction("rw", db.chunks, db.sources, async () => {
      // Re-chunking or deleting a source while the request was in flight must
      // not attach a vector for the old text. The other vectors were paid for
      // and are still right, so only the changed chunks are skipped.
      const current = await db.chunks.bulkGet(toReembed.map((c) => c.id));
      const unchanged = new Set(
        toReembed.filter((c, i) => current[i]?.text === c.text).map((c) => c.id),
      );
      for (const e of result.embeddings) {
        if (!unchanged.has(e.id)) continue;
        await setChunkEmbedding(e.id, e.vector, result.model, {
          dim,
          provider: result.providerId,
        });
        written += 1;
      }

      for (const sourceId of sourceIds) {
        if (!sourceId) continue;
        const remaining = await db.chunks.where("sourceId").equals(sourceId).toArray();
        const complete = remaining.length > 0 && remaining.every((c) => c.embedding && matchesTargetPreset(preset, c));
        await setEmbeddingStatus(sourceId, complete ? "ready" : "missing", {
          provider: String(result.providerId),
          model: result.model,
        });
      }
    });

    return { done: written, total: toReembed.length };
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      cancelEmbed?.();
    },
  };
}
