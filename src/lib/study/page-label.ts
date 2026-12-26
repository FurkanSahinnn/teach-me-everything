import type { SourceType } from "@/lib/db/types";

/** Where in a source something is; the pages of a slide deck are its slides. */
export function pageLabel(type: SourceType, page: number, pick: (tr: string, en: string) => string): string {
  return type === "pptx" ? pick(`slayt ${page}`, `slide ${page}`) : pick(`s. ${page}`, `p. ${page}`);
}
