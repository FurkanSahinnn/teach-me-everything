import type { FlashcardRecord, WorkspaceRecord } from "@/lib/db/types";
import { effectiveNewLimit } from "@/lib/exam/plan";
import { buildSession } from "@/lib/srs/session";
import { spreadClozeSiblings } from "@/lib/srs/siblings";

export type TodayQueueInput = {
  workspaces: Pick<WorkspaceRecord, "id" | "archivedAt" | "examDate">[];
  cards: FlashcardRecord[];
  /** What `countReviewsForDay` returned for each workspace. */
  reviewed: Record<string, { due: number; fresh: number }>;
  limits: { dailyReview: number; dailyNew: number };
  now: number;
};

export type WorkspaceQueue = {
  workspaceId: string;
  /** Overdue cards first, then new ones. */
  order: string[];
  dueCount: number;
  newCount: number;
  /** Cards that are waiting but held back by the daily limit. */
  limited: number;
};

export type TodayQueue = {
  order: string[];
  /** Every non-archived workspace, in the order it was given. */
  workspaces: WorkspaceQueue[];
  dueCount: number;
  newCount: number;
  limited: number;
};

/** One card from each list per round, until all lists are used up. */
function interleave(lists: string[][]): string[] {
  const rounds = Math.max(0, ...lists.map((list) => list.length));
  const order: string[] = [];
  for (let round = 0; round < rounds; round++) {
    for (const list of lists) {
      const id = list[round];
      if (id !== undefined) order.push(id);
    }
  }
  return order;
}

export function buildTodayQueue({ workspaces, cards, reviewed, limits, now }: TodayQueueInput): TodayQueue {
  const byWorkspace = new Map<string, FlashcardRecord[]>();
  for (const card of cards) {
    const group = byWorkspace.get(card.workspaceId);
    if (group) group.push(card);
    else byWorkspace.set(card.workspaceId, [card]);
  }
  const byId = new Map(cards.map((card) => [card.id, card]));

  const parts = workspaces.filter((workspace) => workspace.archivedAt === null).map(({ id, examDate }) => {
    const done = reviewed[id];
    const own = byWorkspace.get(id) ?? [];
    const dailyNew = effectiveNewLimit({
      examDate, now, cards: own, reviewedFresh: done?.fresh ?? 0, dailyNew: limits.dailyNew,
    });
    // Same arithmetic as the workspace's own cards page, so the two share one daily allowance.
    const plan = buildSession({
      cards: own,
      now,
      dueLimit: Math.max(0, limits.dailyReview - (done?.due ?? 0)),
      newLimit: Math.max(0, dailyNew - (done?.fresh ?? 0)),
    });
    const isNew = (cardId: string) => byId.get(cardId)?.reviewCount === 0;
    const due = plan.order.filter((cardId) => !isNew(cardId));
    const fresh = plan.order.filter(isNew);
    return { id, due, fresh, limited: plan.skipped.dueOver + plan.skipped.newOver };
  });

  const oldest = (ids: string[]) => byId.get(ids[0] ?? "")?.dueAt ?? Number.MAX_SAFE_INTEGER;
  const overdue = parts.map((part) => part.due).sort((a, b) => oldest(a) - oldest(b));
  const result = parts.map((part) => ({
    workspaceId: part.id,
    order: spreadClozeSiblings([...part.due, ...part.fresh], byWorkspace.get(part.id) ?? []),
    dueCount: part.due.length,
    newCount: part.fresh.length,
    limited: part.limited,
  }));

  return {
    order: spreadClozeSiblings([...interleave(overdue), ...interleave(parts.map((part) => part.fresh))], cards),
    workspaces: result,
    dueCount: result.reduce((sum, part) => sum + part.dueCount, 0),
    newCount: result.reduce((sum, part) => sum + part.newCount, 0),
    limited: result.reduce((sum, part) => sum + part.limited, 0),
  };
}
