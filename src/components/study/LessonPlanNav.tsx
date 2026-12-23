"use client";

import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useCurriculumItems } from "@/lib/db/hooks";
import { setCurriculumItemStatus } from "@/lib/db/study";
import { lessonNeighbors, statusAfterUndo } from "@/lib/study/plan";
import type { CurriculumItemRecord } from "@/lib/study/types";
import { useOpenLesson } from "./useOpenLesson";
import { useStudyAction } from "./useStudyAction";

/** Where this lesson sits in its plan: previous, done, next. */
export function LessonPlanNav({ workspaceId, item }: { workspaceId: string; item: CurriculumItemRecord }) {
  const pick = useLocalePick();
  const run = useStudyAction();
  const { openingId, openLesson } = useOpenLesson(workspaceId);
  const items = useCurriculumItems(item.curriculumId);
  const { previous, next } = lessonNeighbors(items, item.id);
  const done = item.status === "done";

  return (
    <nav
      aria-label={pick("Ders planında gezinme", "Study plan navigation")}
      className="mb-5 flex flex-wrap items-center gap-2"
    >
      {previous ? (
        <Button
          size="sm"
          variant="ghost"
          loading={openingId === previous.id}
          title={previous.title}
          aria-label={`${pick("Önceki ders", "Previous lesson")}: ${previous.title}`}
          onClick={() => void openLesson(previous.id)}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {pick("Önceki", "Previous")}
        </Button>
      ) : null}
      <Button
        size="sm"
        variant={done ? "ghost" : "default"}
        onClick={() =>
          // A lesson page means a note exists, so undo goes back to "in progress".
          run(() => setCurriculumItemStatus(item.id, done ? statusAfterUndo(true) : "done"))
        }
      >
        <Check className="h-3.5 w-3.5" aria-hidden />
        {done ? pick("Bitti — geri al", "Done — undo") : pick("Bitti olarak işaretle", "Mark done")}
      </Button>
      {next ? (
        <Button
          size="sm"
          variant={done ? "primary" : "ghost"}
          loading={openingId === next.id}
          title={next.title}
          aria-label={`${pick("Sonraki ders", "Next lesson")}: ${next.title}`}
          onClick={() => void openLesson(next.id)}
        >
          {pick("Sonraki", "Next")}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
      ) : null}
    </nav>
  );
}
