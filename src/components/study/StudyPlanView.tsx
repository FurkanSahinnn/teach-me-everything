"use client";

import { ListOrdered, NotebookPen, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  deleteCurriculum,
  describeCurriculumDeletion,
  type CurriculumDeletion,
} from "@/lib/db/study";
import type { CurriculumRecord } from "@/lib/study/types";
import { DraftReview } from "./DraftReview";
import { GenerateCurriculumModal } from "./GenerateCurriculumModal";
import { LessonList } from "./LessonList";
import { OrphanNotes } from "./OrphanNotes";
import { useStudyAction } from "./useStudyAction";
import { useStudyPlanData } from "./useStudyPlanData";

type Props = {
  workspaceId: string;
  workspace: { name: string; goal?: string | undefined };
};

type PendingDelete = { plan: CurriculumRecord; summary: CurriculumDeletion };

export function StudyPlanView({ workspaceId, workspace }: Props) {
  const pick = useLocalePick();
  const run = useStudyAction();
  const data = useStudyPlanData(workspaceId);
  const linkedPlanId = useSearchParams().get("plan");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  if (!data) {
    return (
      <Card padding="lg">
        <Skeleton variant="text" lines={6} />
      </Card>
    );
  }

  const { curricula, items, notes, sources } = data;
  const wantedId = pickedId ?? linkedPlanId;
  const plan =
    curricula.find((c) => c.id === wantedId) ??
    curricula.find((c) => c.status === "active") ??
    curricula[0];
  const planItems = items.filter((item) => item.curriculumId === plan?.id);
  const lessonsWithNote = new Set(notes.map((note) => note.curriculumItemId));
  const itemIds = new Set(items.map((item) => item.id));
  const orphans = notes.filter((note) => !itemIds.has(note.curriculumItemId));
  const hasReadySource = sources.some((source) => source.ingestStatus === "ready");

  const askDelete = (target: CurriculumRecord): void =>
    run(async () => {
      const summary = await describeCurriculumDeletion(target.id);
      setPendingDelete({ plan: target, summary });
    });

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-[30px] font-normal leading-tight tracking-tight text-ink">
            {pick("Ders planı", "Study plan")}
          </h1>
          <p className="mt-1 max-w-[60ch] text-[13.5px] leading-6 text-ink-3">
            {pick(
              "Ders planı kaynaklarını sırayla işlenecek derslere böler; yol haritası bir hedefe giden adımları gösterir.",
              "A study plan splits your sources into lessons to work through in order; a roadmap shows the steps towards a goal.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/w/${workspaceId}/study/journal`}>
            <Button size="sm" variant="ghost">
              <NotebookPen className="h-3.5 w-3.5" aria-hidden />
              {pick("Çalışma günlüğü", "Study journal")}
            </Button>
          </Link>
          {plan ? (
            <Button size="sm" onClick={() => setGeneratorOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {pick("Yeni plan", "New plan")}
            </Button>
          ) : null}
        </div>
      </header>

      {!plan ? (
        hasReadySource ? (
          <EmptyState
            icon={<ListOrdered />}
            title={pick("Henüz ders planın yok", "No study plan yet")}
            description={pick(
              "Hazır kaynaklarından bir plan çıkar; başlamadan önce gözden geçirip değiştirebilirsin.",
              "Build one from your ready sources; you can review and change it before you start.",
            )}
            action={{
              label: pick("Ders planı oluştur", "Create a study plan"),
              onClick: () => setGeneratorOpen(true),
            }}
          />
        ) : (
          <EmptyState
            icon={<ListOrdered />}
            title={pick("Hazır kaynak yok", "No ready source")}
            description={pick(
              "Ders planı kaynaklarından çıkarılır. Bir kaynak ekle ya da eklediğin kaynağın hazır olmasını bekle.",
              "A study plan is built from your sources. Add one, or wait for the one you added to be ready.",
            )}
            action={{ label: pick("Kaynak ekle", "Add a source"), href: `/w/${workspaceId}` }}
          />
        )
      ) : (
        <Card padding="lg">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {curricula.length > 1 ? (
              <select
                aria-label={pick("Ders planı", "Study plan")}
                value={plan.id}
                onChange={(event) => setPickedId(event.target.value)}
                className="min-w-0 max-w-full rounded-[10px] border border-rule bg-paper px-2.5 py-2 text-[13.5px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {curricula.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.status === "draft" ? `${c.title} (${pick("taslak", "draft")})` : c.title}
                  </option>
                ))}
              </select>
            ) : (
              <h2 className="min-w-0 break-words font-serif text-[20px] font-medium text-ink">{plan.title}</h2>
            )}
            {plan.status !== "draft" ? (
              <Button size="sm" variant="ghost" onClick={() => askDelete(plan)}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {pick("Planı sil", "Delete plan")}
              </Button>
            ) : null}
          </div>
          {plan.status === "draft" ? (
            <DraftReview
              key={plan.id}
              workspaceId={workspaceId}
              curriculumId={plan.id}
              items={planItems}
              lessonsWithNote={lessonsWithNote}
              onDiscard={() => askDelete(plan)}
            />
          ) : (
            <LessonList workspaceId={workspaceId} items={planItems} lessonsWithNote={lessonsWithNote} />
          )}
        </Card>
      )}

      <OrphanNotes workspaceId={workspaceId} notes={orphans} />

      <GenerateCurriculumModal
        open={generatorOpen}
        onClose={() => setGeneratorOpen(false)}
        onCreated={setPickedId}
        workspaceId={workspaceId}
        workspace={workspace}
      />

      <ConfirmModal
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={pick("Ders planı silinsin mi?", "Delete this study plan?")}
        description={pendingDelete ? deletionText(pendingDelete, pick) : ""}
        confirmLabel={pick("Sil", "Delete")}
        cancelLabel={pick("Vazgeç", "Cancel")}
        onConfirm={() => {
          if (pendingDelete) run(() => deleteCurriculum(pendingDelete.plan.id));
        }}
      />
    </>
  );
}

function deletionText(
  { plan, summary }: PendingDelete,
  pick: (tr: string, en: string) => string,
): string {
  const { lessons, droppedOutlines, keptNotes } = summary;
  const lines = [
    pick(
      `“${plan.title}” planı ve ${lessons} dersi, ilerleme işaretleriyle birlikte silinir.`,
      `“${plan.title}” and its ${lessons} lessons are deleted, with their progress marks.`,
    ),
  ];
  if (droppedOutlines > 0) {
    lines.push(
      pick(
        `Hiç dokunulmamış ${droppedOutlines} otomatik ders taslağı da silinir.`,
        `${droppedOutlines} untouched ${droppedOutlines === 1 ? "outline is" : "outlines are"} deleted too.`,
      ),
    );
  }
  if (keptNotes > 0) {
    lines.push(
      pick(
        `Senin ya da AI'ın yazdığı ${keptNotes} ders notu kalır; bu sayfanın altında bulursun.`,
        keptNotes === 1
          ? "1 lesson note you or the AI wrote stays; you find it at the bottom of this page."
          : `${keptNotes} lesson notes you or the AI wrote stay; you find them at the bottom of this page.`,
      ),
    );
  }
  lines.push(pick("Kaynakların ve çalışma günlüğün silinmez.", "Your sources and study journal are not deleted."));
  return lines.join(" ");
}
