"use client";

import { Check, CircleDashed, CircleDot } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useLocalePick } from "@/i18n/IntlProvider";
import { setCurriculumItemStatus } from "@/lib/db/study";
import { planProgress, statusAfterUndo } from "@/lib/study/plan";
import type { CurriculumItemRecord } from "@/lib/study/types";
import { useOpenLesson } from "./useOpenLesson";
import { useStudyAction } from "./useStudyAction";

type Props = {
  workspaceId: string;
  items: CurriculumItemRecord[];
  /** Ids of lessons that already have a note. */
  lessonsWithNote: ReadonlySet<string>;
};

export function LessonList({ workspaceId, items, lessonsWithNote }: Props) {
  const pick = useLocalePick();
  const run = useStudyAction();
  const { openingId, openLesson } = useOpenLesson(workspaceId);
  const { done, total, percent, next } = planProgress(items);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="text-[13px] text-ink-3">
          {pick(`${total} dersten ${done} tanesi bitti`, `${done} of ${total} lessons done`)}
        </div>
        <div
          role="progressbar"
          aria-label={pick("Plan ilerlemesi", "Plan progress")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-2 overflow-hidden rounded-full bg-paper-3"
        >
          <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
        </div>
      </div>

      {next ? (
        <Button
          variant="primary"
          loading={openingId === next.id}
          onClick={() => void openLesson(next.id)}
        >
          {pick("Sıradaki ders", "Next lesson")}: {next.title}
        </Button>
      ) : (
        <p className="text-[14px] font-medium text-ink">
          {pick("Bu plandaki bütün dersleri bitirdin.", "You finished every lesson in this plan.")}
        </p>
      )}

      <ol className="space-y-2">
        {items.map((item, index) => {
          const isDone = item.status === "done";
          const started = item.status === "active";
          const Icon = isDone ? Check : started ? CircleDot : CircleDashed;
          return (
            <li
              key={item.id}
              className="flex flex-wrap items-start gap-3 rounded-[10px] border border-rule bg-paper-2 p-3"
            >
              <div className="min-w-0 flex-1 basis-56">
                <button
                  type="button"
                  onClick={() => void openLesson(item.id)}
                  className="break-words rounded text-left text-[14.5px] font-semibold text-ink hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="mr-2 font-mono text-[12px] text-ink-4">{index + 1}.</span>
                  <span>{item.title}</span>
                </button>
                <p className="mt-1 break-words text-[12.5px] leading-5 text-ink-3">{item.objective}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-ink-4">
                  <Chip variant="muted" size="sm">
                    <Icon className="mr-1 inline h-3 w-3" aria-hidden />
                    {isDone
                      ? pick("Bitti", "Done")
                      : started
                        ? pick("Devam ediyor", "In progress")
                        : pick("Başlanmadı", "Not started")}
                  </Chip>
                  <span>
                    ~{item.estimatedMinutes} {pick("dk", "min")}
                  </span>
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={
                  isDone
                    ? pick(`“${item.title}” dersini bitmedi yap`, `Mark “${item.title}” as not done`)
                    : pick(`“${item.title}” dersini bitti yap`, `Mark “${item.title}” as done`)
                }
                onClick={() =>
                  run(() =>
                    setCurriculumItemStatus(
                      item.id,
                      isDone ? statusAfterUndo(lessonsWithNote.has(item.id)) : "done",
                    ),
                  )
                }
              >
                {isDone ? pick("Geri al", "Undo") : pick("Bitti", "Mark done")}
              </Button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
