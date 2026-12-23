import { EMBED_PRESETS } from "@/lib/ai/providers/embed-presets";
import type { ProviderId } from "@/lib/ai/providers/types";
import type { ChunkRecord, SourceRecord } from "@/lib/db/types";
import { presetToProviderId } from "@/lib/ingest/reembed";

/**
 * Which provider and model made the stored vectors, or null when that cannot be
 * told. A query must never be embedded by a guessed provider: it would send the
 * question somewhere the user did not choose.
 */
export function embeddingOrigin(
  chunks: ChunkRecord[],
  sources: readonly SourceRecord[],
): { provider: ProviderId; model: string } | null {
  for (const chunk of chunks) {
    const source = sources.find((s) => s.id === chunk.sourceId);
    const model = chunk.embeddingModel ?? source?.embeddingModel;
    if (!model) continue;
    const preset = Object.values(EMBED_PRESETS).find((p) => p.model === model);
    const provider =
      chunk.embeddingProvider ?? source?.embeddingProvider ?? (preset && presetToProviderId(preset.id));
    if (provider) return { provider: provider as ProviderId, model };
  }
  // Vectors with a provider but no model name use that provider's default.
  const chunk = chunks.find((c) => c.embeddingProvider === "openai");
  return chunk ? { provider: "openai", model: "text-embedding-3-small" } : null;
}
