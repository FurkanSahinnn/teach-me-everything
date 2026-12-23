import { expect, it } from "vitest";
import type { FlashcardRecord } from "@/lib/db/types";
import { memoTodayQueue } from "./today-memo";

const NOW = new Date(2027, 4, 1, 12).getTime();

function card(id: string, dueAt: number): FlashcardRecord {
  return {
    id, workspaceId: "a", question: id, answer: "A", tags: [], ease: 2.5, interval: 1, repetitions: 1,
    dueAt, lastReviewedAt: null, lastRating: null, reviewCount: 1, successCount: 1, againCount: 0,
    leech: false, createdAt: 1, updatedAt: 1,
  };
}

it("builds the queue again only when a card becomes due, or the data, limits or day change", () => {
  const data = {
    workspaces: [{ id: "a", archivedAt: null }],
    cards: [card("now", NOW - 1000), card("soon", NOW + 60_000)],
    reviewed: {},
  };
  const limits = { dailyReview: 200, dailyNew: 20 };
  const first = memoTodayQueue(data, limits, NOW);

  expect(memoTodayQueue(data, limits, NOW + 15_000)).toBe(first);
  expect(memoTodayQueue(data, limits, NOW - 500)).toBe(first);
  const later = memoTodayQueue(data, limits, NOW + 60_000);
  expect(later.order).toEqual(["now", "soon"]);
  expect(memoTodayQueue(data, { ...limits }, NOW + 61_000)).not.toBe(later);
  expect(memoTodayQueue({ ...data }, limits, NOW + 61_000)).not.toBe(later);
  const tomorrow = memoTodayQueue(data, limits, NOW + 61_000);
  expect(memoTodayQueue(data, limits, NOW + 86_400_000)).not.toBe(tomorrow);
});
