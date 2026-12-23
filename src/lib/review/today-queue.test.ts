import { describe, expect, it } from "vitest";
import type { FlashcardRecord } from "@/lib/db/types";
import { buildTodayQueue } from "./today-queue";

const NOW = 1_000_000;
const LIMITS = { dailyReview: 200, dailyNew: 20 };

function card(id: string, workspaceId: string, patch: Partial<FlashcardRecord> = {}): FlashcardRecord {
  return {
    id, workspaceId, question: id, answer: "A", tags: [], ease: 2.5, interval: 1, repetitions: 1,
    dueAt: NOW - 100, lastReviewedAt: null, lastRating: null, reviewCount: 1, successCount: 1,
    againCount: 0, leech: false, createdAt: 1, updatedAt: 1, ...patch,
  };
}

const ws = (id: string, archivedAt: number | null = null) => ({ id, archivedAt });

describe("buildTodayQueue", () => {
  it("interleaves workspaces so a large one does not block the others", () => {
    const cards = [
      card("a1", "a", { dueAt: 10 }), card("a2", "a", { dueAt: 20 }), card("a3", "a", { dueAt: 30 }),
      card("b1", "b", { dueAt: 50 }),
    ];
    const plan = buildTodayQueue({ workspaces: [ws("b"), ws("a")], cards, reviewed: {}, limits: LIMITS, now: NOW });
    // The workspace holding the most overdue card opens each round.
    expect(plan.order).toEqual(["a1", "b1", "a2", "a3"]);
    expect(plan.dueCount).toBe(4);
  });

  it("puts every overdue card before any new card", () => {
    const cards = [
      card("a-new", "a", { reviewCount: 0 }),
      card("a-due", "a"),
      card("b-due1", "b", { dueAt: 10 }), card("b-due2", "b", { dueAt: 20 }),
    ];
    const plan = buildTodayQueue({ workspaces: [ws("a"), ws("b")], cards, reviewed: {}, limits: LIMITS, now: NOW });
    expect(plan.order).toEqual(["b-due1", "a-due", "b-due2", "a-new"]);
    expect(plan.newCount).toBe(1);
  });

  it("applies the daily limits to each workspace, minus what it already reviewed today", () => {
    const cards = [
      card("a1", "a", { dueAt: 1 }), card("a2", "a", { dueAt: 2 }), card("a3", "a", { dueAt: 3 }),
      card("an1", "a", { reviewCount: 0, createdAt: 1 }), card("an2", "a", { reviewCount: 0, createdAt: 2 }),
      card("b1", "b", { dueAt: 4 }), card("b2", "b", { dueAt: 5 }), card("b3", "b", { dueAt: 6 }),
    ];
    const plan = buildTodayQueue({
      workspaces: [ws("a"), ws("b")], cards, now: NOW,
      limits: { dailyReview: 2, dailyNew: 1 },
      reviewed: { a: { due: 1, fresh: 1 } },
    });
    expect(plan.workspaces.map(({ workspaceId, order, limited }) => ({ workspaceId, order, limited }))).toEqual([
      { workspaceId: "a", order: ["a1"], limited: 4 },
      { workspaceId: "b", order: ["b1", "b2"], limited: 1 },
    ]);
    expect(plan.order).toEqual(["a1", "b1", "b2"]);
    expect(plan.limited).toBe(5);
  });

  it("leaves out archived workspaces, unknown workspaces and cards that are not due yet", () => {
    const cards = [card("live", "a"), card("later", "a", { dueAt: NOW + 1 }), card("old", "z"), card("orphan", "gone")];
    const plan = buildTodayQueue({ workspaces: [ws("a"), ws("z", 5)], cards, reviewed: {}, limits: LIMITS, now: NOW });
    expect(plan.order).toEqual(["live"]);
    expect(plan.workspaces.map((entry) => entry.workspaceId)).toEqual(["a"]);
  });
});

describe("buildTodayQueue with an exam ahead", () => {
  it("raises the new-card limit only for the workspace whose exam needs more", () => {
    const fresh = (prefix: string) =>
      Array.from({ length: 40 }, (_, i) => card(`${prefix}${i}`, prefix, { reviewCount: 0 }));
    const plan = buildTodayQueue({
      workspaces: [{ ...ws("a"), examDate: "2027-01-03" }, ws("b")],
      cards: [...fresh("a"), ...fresh("b")],
      reviewed: {},
      limits: { dailyReview: 200, dailyNew: 5 },
      now: new Date(2027, 0, 1, 12).getTime(),
    });
    expect(plan.workspaces.map((entry) => entry.newCount)).toEqual([40, 5]);
  });
});

describe("buildTodayQueue with fill-in-the-blank cards", () => {
  it("keeps the cards of one text apart in the combined and the workspace order", () => {
    const cloze = (index: number) => ({ text: "{{c1::a}} {{c2::b}}", index, groupId: "g" });
    const cards = [
      card("c1", "a", { dueAt: 10, cloze: cloze(1) }),
      card("c2", "a", { dueAt: 20, cloze: cloze(2) }),
      card("new", "a", { reviewCount: 0 }),
    ];
    const plan = buildTodayQueue({ workspaces: [ws("a")], cards, reviewed: {}, limits: LIMITS, now: NOW });
    expect(plan.order).toEqual(["c1", "new", "c2"]);
    expect(plan.workspaces[0]?.order).toEqual(["c1", "new", "c2"]);
  });
});
