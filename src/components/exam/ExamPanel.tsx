"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useState } from "react";
import { WorkspaceBadge } from "@/components/today/WorkspaceBadge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useExamPlans } from "@/lib/exam/use-exam-plans";
import { daysLeftLabel, ExamDetails } from "./ExamDetails";

const HINT_KEY = "tme:exam-hint-dismissed";

export function ExamPanel() {
  const pick = useLocalePick();
  const state = useExamPlans();
  const [dismissed, setDismissed] = useState(() => typeof window !== "undefined" && window.localStorage.getItem(HINT_KEY) === "1");

  if (state.status === "loading") return <Skeleton variant="rect" height={24} />;
  if (state.status === "error") {
    return (
      <p role="alert" className="mb-6 text-sm text-err">
        {pick("Sınav planın yüklenemedi. Sayfayı yenile.", "Couldn’t load your exam plan. Reload the page.")} {state.message}
      </p>
    );
  }

  if (!state.anyExamDate) {
    if (dismissed || !state.hasWorkspaces) return null;
    return (
      <div className="mb-4 flex items-center justify-between gap-3 text-sm text-ink-3">
        <p>{pick(
          "Sınavın mı var? Çalışma alanına sınav tarihi ekle, her gün ne yapacağını burada gör.",
          "Have an exam coming? Add an exam date to a workspace and see here what to do each day.",
        )}</p>
        <Button size="icon-sm" variant="ghost" className="shrink-0 shadow-none" aria-label={pick("Kapat", "Dismiss")}
          onClick={() => { window.localStorage.setItem(HINT_KEY, "1"); setDismissed(true); }}
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>
    );
  }

  const ahead = state.entries.filter((entry) => entry.plan.phase !== "past");
  if (ahead.length === 0) return null;
  return (
    <section aria-label={pick("Sınavların", "Your exams")} className="mb-8">
      <h2 className="mb-3 text-sm font-semibold text-ink">{pick("Sınavların", "Your exams")}</h2>
      <ul className="space-y-3">
        {ahead.map((entry) => {
          const { workspace, plan } = entry;
          const name = pick(workspace.name, workspace.nameEn ?? workspace.name);
          return (
            <li key={workspace.id} aria-label={name} className="rounded-2xl border border-rule bg-paper-2 p-4">
              <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <WorkspaceBadge workspace={workspace} />
                <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{name}</h3>
                <span className="text-sm text-ink-2">{daysLeftLabel(pick, plan.daysLeft)}</span>
                <Link href={`/w/${workspace.id}?plan=1`} className="rounded text-sm font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                  {pick("Planı gör", "See the plan")}
                </Link>
              </div>
              <ExamDetails entry={entry} topicLimit={2} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
