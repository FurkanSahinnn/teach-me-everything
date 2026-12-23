"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCurrentTime } from "@/hooks/useCurrentTime";
import { countReviewsForDay } from "@/lib/db/flashcards";
import { listQuizSessionsByWorkspace } from "@/lib/db/quiz-sessions";
import { db } from "@/lib/db/schema";
import type { WorkspaceRecord } from "@/lib/db/types";
import { listWorkspaces } from "@/lib/db/workspaces";
import { usePrefs } from "@/stores/prefs";
import { buildExamPlan, type ExamPlan, type WeakTopic } from "./plan";

export type NamedTopic = WeakTopic & { name: string; nameEn: string };
export type ExamEntry = { workspace: WorkspaceRecord; plan: ExamPlan; topics: NamedTopic[] };

export type ExamPlansState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; hasWorkspaces: boolean; anyExamDate: boolean; entries: ExamEntry[] };

async function loadWorkspace(workspace: WorkspaceRecord, dayStart: number) {
  const { id } = workspace;
  const [cards, sessions, sources, decks, reviewedToday] = await Promise.all([
    db.flashcards.where("workspaceId").equals(id).toArray(),
    listQuizSessionsByWorkspace(id, Number.MAX_SAFE_INTEGER),
    db.sources.where("workspaceId").equals(id).toArray(),
    db.decks.where("workspaceId").equals(id).toArray(),
    countReviewsForDay(id, dayStart),
  ]);
  return { workspace, cards, sessions, sources, decks, reviewedToday };
}

/** Plans of the non-archived workspaces that have an exam date, nearest first.
 *  `workspaceId` narrows it to one. */
export function useExamPlans(workspaceId?: string): ExamPlansState {
  const now = useCurrentTime(15_000);
  const limits = usePrefs((state) => state.srs);
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const data = useLiveQuery(async () => {
    try {
      const all = await listWorkspaces();
      const dated = all.filter((workspace) => workspace.examDate && (!workspaceId || workspace.id === workspaceId));
      return {
        hasWorkspaces: all.length > 0,
        anyExamDate: all.some((workspace) => workspace.examDate),
        rows: await Promise.all(dated.map((workspace) => loadWorkspace(workspace, dayStart))),
      };
    } catch (error) {
      return { error: String(error) };
    }
  }, [dayStart, workspaceId]);

  if (!data) return { status: "loading" };
  if ("error" in data) return { status: "error", message: data.error };

  const entries = data.rows.flatMap(({ workspace, cards, sessions, sources, decks, reviewedToday }): ExamEntry[] => {
    const plan = buildExamPlan({
      examDate: workspace.examDate!,
      now,
      cards,
      sessions,
      limits,
      reviewedToday,
      canQuiz: sources.some((source) => source.ingestStatus === "ready"),
    });
    if (!plan) return [];
    // A topic whose source or deck was deleted has no name and nowhere to go.
    const topics = plan.weakTopics.flatMap((topic): NamedTopic[] => {
      if (topic.kind === "source") {
        const source = sources.find((entry) => entry.id === topic.id);
        return source ? [{ ...topic, name: source.title, nameEn: source.titleEn ?? source.title }] : [];
      }
      const deck = decks.find((entry) => entry.id === topic.id);
      return deck ? [{ ...topic, name: deck.name, nameEn: deck.nameEn ?? deck.name }] : [];
    });
    return [{ workspace, plan, topics }];
  });
  entries.sort((a, b) => a.plan.daysLeft - b.plan.daysLeft);
  return { status: "ready", hasWorkspaces: data.hasWorkspaces, anyExamDate: data.anyExamDate, entries };
}
