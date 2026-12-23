import { EMBED_PRESETS, type EmbedPresetId } from "@/lib/ai/providers/embed-presets";
import { usePrefs } from "@/stores/prefs";

/** The bound embedding model; a preset that no longer exists falls back to the default. */
export function useCurrentEmbedPreset(): EmbedPresetId {
  const bound = usePrefs((s) => s.modelBindings.embedPresetId);
  return bound in EMBED_PRESETS ? (bound as EmbedPresetId) : "openai-3-small";
}
