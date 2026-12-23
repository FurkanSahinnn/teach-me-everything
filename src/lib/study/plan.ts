import type { CurriculumItemRecord, CurriculumItemStatus, LessonNoteRecord } from "./types";

/** `modelId` of the lesson outline the app writes itself, without any AI. */
export const LOCAL_DRAFT_MODEL_ID = "local-draft";

export type PlanProgress = {
  total: number;
  done: number;
  percent: number;
  next: CurriculumItemRecord | undefined;
};

/** Expects `items` in lesson order. */
export function planProgress(items: readonly CurriculumItemRecord[]): PlanProgress {
  const counted = items.filter((item) => item.status !== "skipped");
  const done = counted.filter((item) => item.status === "done").length;
  return {
    total: counted.length,
    done,
    percent: counted.length === 0 ? 0 : Math.round((done / counted.length) * 100),
    next:
      counted.find((item) => item.status === "active") ??
      counted.find((item) => item.status === "not_started"),
  };
}

export function lessonNeighbors(
  items: readonly CurriculumItemRecord[],
  itemId: string,
): { previous: CurriculumItemRecord | undefined; next: CurriculumItemRecord | undefined } {
  const index = items.findIndex((item) => item.id === itemId);
  if (index < 0) return { previous: undefined, next: undefined };
  return { previous: items[index - 1], next: items[index + 1] };
}

export function statusAfterUndo(hasNote: boolean): CurriculumItemStatus {
  return hasNote ? "active" : "not_started";
}

/** A note that can be dropped with its lesson: the user put nothing into it. */
export function isUntouchedOutline(
  note: Pick<LessonNoteRecord, "modelId" | "createdAt" | "updatedAt">,
  hasJournalEntries: boolean,
): boolean {
  return (
    note.modelId === LOCAL_DRAFT_MODEL_ID &&
    note.updatedAt === note.createdAt &&
    !hasJournalEntries
  );
}
