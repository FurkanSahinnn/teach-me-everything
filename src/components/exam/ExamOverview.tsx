"use client";

import { Archive, CalendarDays, CalendarPlus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useWorkspaceArchive } from "@/components/workspaces/useWorkspaceArchive";
import { WorkspaceFormModal } from "@/components/workspaces/WorkspaceFormModal";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { WorkspaceRecord } from "@/lib/db/types";
import { updateWorkspace } from "@/lib/db/workspaces";
import type { ExamDay } from "@/lib/exam/plan";
import { useExamPlans } from "@/lib/exam/use-exam-plans";
import { daysLeftLabel, ExamDetails, newCards, reviews } from "./ExamDetails";

/** The exam section of a workspace overview. */
export function ExamOverview({ workspace }: { workspace: WorkspaceRecord }) {
  // Remounted per workspace: a live query keeps the previous result while it reloads,
  // which would show another workspace's plan with working buttons.
  return <Overview key={workspace.id} workspace={workspace} />;
}

function Overview({ workspace }: { workspace: WorkspaceRecord }) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const { archive } = useWorkspaceArchive();
  const state = useExamPlans(workspace.id);
  const planRequested = useSearchParams().get("plan") === "1";
  const [editing, setEditing] = useState(false);

  if (workspace.archivedAt !== null || state.status === "loading") return null;
  if (state.status === "error") {
    return (
      <p role="alert" className="mb-6 text-sm text-err">
        {pick("Sınav planın yüklenemedi. Sayfayı yenile.", "Couldn’t load your exam plan. Reload the page.")} {state.message}
      </p>
    );
  }

  const entry = state.entries[0];
  const form = (
    <WorkspaceFormModal open={editing} onClose={() => setEditing(false)} mode="edit" initial={workspace} />
  );

  async function removeDate(): Promise<void> {
    try {
      await updateWorkspace(workspace.id, { examDate: undefined });
    } catch (error) {
      toast({ variant: "error", title: pick("Tarih kaldırılamadı", "Couldn’t remove the date"), description: error instanceof Error ? error.message : String(error) });
    }
  }

  if (!entry) {
    return (
      <div className="mb-6">
        <Button size="sm" variant="ghost" className="shadow-none" onClick={() => setEditing(true)}>
          <CalendarPlus className="size-4" aria-hidden /> {pick("Sınav tarihi ekle", "Add exam date")}
        </Button>
        {form}
      </div>
    );
  }

  const { plan } = entry;
  // From the same read as the plan: right after a change the prop can still be the old record.
  const examDate = entry.workspace.examDate!;
  const format = new Intl.DateTimeFormat(pick("tr", "en"), { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
  const formatDate = (date: string): string => format.format(new Date(`${date}T00:00:00Z`));

  return (
    <section aria-labelledby="exam-heading" className="mb-6 rounded-2xl border border-rule bg-paper-2 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <CalendarDays className="size-5 shrink-0 text-accent" aria-hidden />
        <h2 id="exam-heading" className="text-base font-semibold text-ink">{pick("Sınav planı", "Exam plan")}</h2>
        {plan.phase !== "past" ? (
          <>
            <span className="text-sm text-ink-2">{daysLeftLabel(pick, plan.daysLeft)}</span>
            <span className="text-sm text-ink-3">{formatDate(examDate)}</span>
            <Button size="sm" variant="ghost" className="ml-auto shadow-none" onClick={() => setEditing(true)}>
              {pick("Tarihi değiştir", "Change date")}
            </Button>
          </>
        ) : null}
      </div>

      {plan.phase === "past" ? (
        <>
          <p className="text-sm text-ink-2">
            {pick("Sınav geride kaldı, emeğine sağlık! Bu çalışma alanıyla ne yapmak istersin?",
              "The exam is behind you, well done for the work! What would you like to do with this workspace?")}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void removeDate()}>{pick("Sınav tarihini kaldır", "Remove exam date")}</Button>
            <Button size="sm" variant="ghost" className="shadow-none" onClick={() => void archive(workspace.id)}>
              <Archive className="size-4" aria-hidden /> {pick("Çalışma alanını arşivle", "Archive workspace")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <ExamDetails entry={entry} topicLimit={3} />
          {plan.days.length > 0 ? (
            <details className="mt-4 border-t border-rule pt-3" open={planRequested}>
              <summary className="cursor-pointer rounded text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-accent">
                {pick("Gün gün plan", "Day by day")}
              </summary>
              <ol className="mt-2 max-h-80 divide-y divide-rule-soft overflow-y-auto text-sm">
                {plan.days.map((day, index) => (
                  <li key={day.date} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                    <span className={index === 0 ? "font-semibold text-ink" : "text-ink-2"}>
                      {index === 0 ? pick("Bugün", "Today") : formatDate(day.date)}
                    </span>
                    <span className="text-ink-3">{describeDay(day)}</span>
                  </li>
                ))}
                {plan.moreDays > 0 ? (
                  <li className="py-2 text-ink-3">
                    {pick(`Sınava kadar ${plan.moreDays} gün daha var.`, `${plan.moreDays} more days until the exam.`)}
                  </li>
                ) : null}
                <li className="flex justify-between gap-4 py-2 font-semibold text-accent-ink">
                  <span>{formatDate(examDate)}</span>
                  <span>{pick("Sınav günü", "Exam day")}</span>
                </li>
              </ol>
              <p className="mt-2 text-xs text-ink-3">
                {pick("İleri günlerin sayıları tahmindir; plan her gün güncellenir.", "Numbers for later days are estimates; the plan updates every day.")}
              </p>
            </details>
          ) : null}
        </>
      )}
      {form}
    </section>
  );

  function describeDay(day: ExamDay): string {
    const parts = [
      day.newCards > 0 ? newCards(pick, day.newCards) : null,
      day.reviews > 0 ? reviews(pick, day.reviews) : null,
      day.quiz ? "quiz" : null,
      day.revision ? pick("genel tekrar", "revision") : null,
    ].filter((part) => part !== null);
    return parts.length > 0 ? parts.join(" · ") : pick("Planlı kart yok", "Nothing planned");
  }
}
