import { resolveContextWindow } from "@/lib/ai/context-window";
import type { GatheredNote } from "./types";

/** Upper bound for one generation's note text, whatever the window: keeps cost bounded. */
export const FOLDER_TOKEN_CAP = 100_000;

/**
 * Limit when the window is unknown (most local models). Ollama's default
 * context is small and it truncates silently, so stay conservative.
 */
export const UNKNOWN_WINDOW_TOKENS = 16_000;

/**
 * Most note text one generation may send to `modelId` (the upstream model
 * id). Half the window leaves room for the prompt, the answer and the
 * character-based estimate running low on Turkish text.
 */
export function folderTokenLimit(modelId: string): number {
  const window = resolveContextWindow(modelId);
  if (window === null) return UNKNOWN_WINDOW_TOKENS;
  return Math.min(FOLDER_TOKEN_CAP, Math.floor(window / 2));
}

export type SelectionSummary = {
  chosen: GatheredNote[];
  ids: Set<string>;
  tokens: number;
  passages: number;
  overBudget: boolean;
};

/**
 * What the review screen would send: every note that fits the limit on its
 * own, minus the ones the user unchecked. Over the limit is reported, never
 * trimmed.
 */
export function summarizeSelection(
  notes: readonly GatheredNote[],
  deselected: ReadonlySet<string>,
  limit: number,
): SelectionSummary {
  const chosen = notes.filter((n) => n.tokens <= limit && !deselected.has(n.id));
  const tokens = chosen.reduce((sum, n) => sum + n.tokens, 0);
  return {
    chosen,
    ids: new Set(chosen.map((n) => n.id)),
    tokens,
    passages: chosen.reduce((sum, n) => sum + n.passages.length, 0),
    overBudget: tokens > limit,
  };
}

/** Estimated tokens of the selected notes. */
export function selectionTokens(
  notes: ReadonlyArray<{ id: string; tokens: number }>,
  selected: ReadonlySet<string>,
): number {
  let total = 0;
  for (const n of notes) if (selected.has(n.id)) total += n.tokens;
  return total;
}
