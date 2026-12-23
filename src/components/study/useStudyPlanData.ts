"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/schema";
import { listSources } from "@/lib/db/sources";
import { listCurriculaByWorkspace, listLessonNotesByWorkspace } from "@/lib/db/study";

/**
 * Everything the plan screen shows, read in one go. `undefined` while loading:
 * the shared list hooks start at `[]`, which would flash the "no plan" state.
 */
export function useStudyPlanData(workspaceId: string) {
  return useLiveQuery(async () => {
    const [sources, curricula, items, notes] = await Promise.all([
      listSources(workspaceId),
      listCurriculaByWorkspace(workspaceId),
      db.curriculumItems.where("workspaceId").equals(workspaceId).toArray(),
      listLessonNotesByWorkspace(workspaceId),
    ]);
    return {
      sources,
      // Newest first and stable: editing a plan must not reshuffle the picker.
      curricula: curricula.sort((a, b) => b.createdAt - a.createdAt),
      items: items.sort((a, b) => a.order - b.order),
      notes,
    };
  }, [workspaceId]);
}
