import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useDashboardStats } from "./hooks";
import { db } from "./schema";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe("useDashboardStats", () => {
  it("counts a streak longer than the 30-day heatmap window", async () => {
    const now = Date.now();
    const noonDaysAgo = (days: number): number => {
      const d = new Date(now);
      d.setDate(d.getDate() - days);
      d.setHours(12, 0, 0, 0);
      return d.getTime();
    };
    // Today's review is "now"; the gap on day 45 ends the streak.
    const stamps = [now, ...Array.from({ length: 44 }, (_, i) => noonDaysAgo(i + 1)), noonDaysAgo(46)];
    await db.reviewLogs.bulkAdd(
      stamps.map((reviewedAt, i) => ({
        id: `r${i}`,
        flashcardId: "f",
        workspaceId: "w",
        rating: "good" as const,
        intervalBefore: 0,
        intervalAfter: 1,
        easeBefore: 2.5,
        easeAfter: 2.5,
        reviewedAt,
      })),
    );

    const { result, unmount } = renderHook(() => useDashboardStats());
    await waitFor(() => expect(result.current.streakDays).toBe(45));
    expect(result.current.streakHeatmap).toHaveLength(30);
    unmount();
  });
});
