import type { useLocalePick } from "@/i18n/IntlProvider";

/**
 * Text for a failed model install or delete. Rust rejects with a bare string;
 * `already_downloading` is its code for a model that another install still holds.
 */
export function downloadErrorText(err: unknown, pick: ReturnType<typeof useLocalePick>): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message !== "already_downloading") return message;
  return pick(
    "Bu model şu anda indiriliyor. İndirme bitince yeniden dene.",
    "This model is being downloaded right now. Try again when the download has finished.",
  );
}
