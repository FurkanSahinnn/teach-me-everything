"use client";

import { ArrowDown, ArrowUp, BookOpen, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Input } from "@/components/ui/Input";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  activateCurriculum,
  moveCurriculumItem,
  removeCurriculumItem,
  renameCurriculumItem,
} from "@/lib/db/study";
import type { CurriculumItemRecord } from "@/lib/study/types";
import { useOpenLesson } from "./useOpenLesson";
import { useStudyAction } from "./useStudyAction";

type Props = {
  workspaceId: string;
  curriculumId: string;
  items: CurriculumItemRecord[];
  lessonsWithNote: ReadonlySet<string>;
  onDiscard: () => void;
};

/** A new plan, before the user says yes to it. */
export function DraftReview({ workspaceId, curriculumId, items, lessonsWithNote, onDiscard }: Props) {
  const pick = useLocalePick();
  const run = useStudyAction();
  const { openLesson } = useOpenLesson(workspaceId);
  const [removing, setRemoving] = useState<CurriculumItemRecord | null>(null);

  function rename(item: CurriculumItemRecord, input: HTMLInputElement): void {
    const next = input.value.trim();
    if (!next) input.value = item.title;
    else if (next !== item.title) run(() => renameCurriculumItem(item.id, next));
  }

  return (
    <div className="space-y-4">
      <p className="rounded-[10px] border border-accent-soft bg-accent-wash p-3 text-[13px] leading-6 text-ink">
        {pick(
          "Bu plan henüz taslak. Ders adlarını düzelt, sırayı değiştir, istemediklerini çıkar; sonra planı kullan.",
          "This plan is still a draft. Fix lesson names, change the order and remove what you do not want, then use the plan.",
        )}
      </p>

      <ol className="space-y-2">
        {items.map((item, index) => (
          <li key={item.id} className="rounded-[10px] border border-rule bg-paper-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[12px] text-ink-4" aria-hidden>
                {index + 1}.
              </span>
              <Input
                defaultValue={item.title}
                aria-label={pick(`${index + 1}. dersin adı`, `Name of lesson ${index + 1}`)}
                className="min-w-0 flex-1 basis-48"
                onKeyDown={(event) => {
                  if (event.key === "Enter") rename(item, event.currentTarget);
                }}
                onBlur={(event) => rename(item, event.currentTarget)}
              />
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={index === 0}
                aria-label={pick(`“${item.title}” dersini yukarı taşı`, `Move “${item.title}” up`)}
                onClick={() => run(() => moveCurriculumItem(item.id, "up"))}
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={index === items.length - 1}
                aria-label={pick(`“${item.title}” dersini aşağı taşı`, `Move “${item.title}” down`)}
                onClick={() => run(() => moveCurriculumItem(item.id, "down"))}
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden />
              </Button>
              {lessonsWithNote.has(item.id) ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={pick(`“${item.title}” dersini aç`, `Open “${item.title}”`)}
                  onClick={() => void openLesson(item.id)}
                >
                  <BookOpen className="h-3.5 w-3.5" aria-hidden />
                </Button>
              ) : null}
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={items.length === 1}
                aria-label={pick(`“${item.title}” dersini çıkar`, `Remove “${item.title}”`)}
                onClick={() => setRemoving(item)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
            <p className="mt-2 break-words text-[12.5px] leading-5 text-ink-3">{item.objective}</p>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => run(() => activateCurriculum(curriculumId))}>
          {pick("Planı kullan", "Use this plan")}
        </Button>
        <Button variant="ghost" onClick={onDiscard}>
          {pick("Planı at", "Discard plan")}
        </Button>
      </div>

      <ConfirmModal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={pick("Ders çıkarılsın mı?", "Remove this lesson?")}
        description={pick(
          `“${removing?.title ?? ""}” plandan silinir. Bu derste yazdığın ya da AI'ın yazdığı not varsa saklanır.`,
          `“${removing?.title ?? ""}” is removed from the plan. A note you or the AI wrote for it is kept.`,
        )}
        confirmLabel={pick("Çıkar", "Remove")}
        cancelLabel={pick("Vazgeç", "Cancel")}
        onConfirm={() => {
          if (removing) run(() => removeCurriculumItem(removing.id));
        }}
      />
    </div>
  );
}
