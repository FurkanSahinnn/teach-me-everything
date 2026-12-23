import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFlashcard } from "./flashcards";
import { useDashboardActivity, useDashboardStats } from "./hooks";
import { db } from "./schema";
import { createSource } from "./sources";
import { archiveWorkspace, createWorkspace } from "./workspaces";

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

describe("archived workspaces in the dashboard hooks", () => {
  it("leaves their content out of totals and due counts but keeps past reviews", async () => {
    const old = await createWorkspace({ name: "Eski", color: "#000", initials: "E" });
    const live = await createWorkspace({ name: "Yeni", color: "#000", initials: "Y" });
    for (const ws of [old, live]) {
      await createSource({ workspaceId: ws.id, type: "pdf", title: ws.name });
      await createFlashcard({ workspaceId: ws.id, question: "q", answer: "a" });
      await db.highlights.add({ id: `h-${ws.id}`, workspaceId: ws.id, sourceId: "s", text: "t", color: "yellow", createdAt: Date.now() } as never);
    }
    await db.reviewLogs.add({ id: "r", flashcardId: "f", workspaceId: old.id, rating: "good", intervalBefore: 0, intervalAfter: 1, easeBefore: 2.5, easeAfter: 2.5, reviewedAt: Date.now() - 1000 });
    await archiveWorkspace(old.id);

    const stats = renderHook(() => useDashboardStats());
    const activity = renderHook(() => useDashboardActivity());
    await waitFor(() => expect(stats.result.current.loading).toBe(false));
    await waitFor(() => expect(activity.result.current.loading).toBe(false));

    expect(stats.result.current).toMatchObject({
      workspaceCount: 1, sourceCount: 1, flashcardCount: 1, dueFlashcardCount: 1, highlightCount: 1,
      weeklyReviewCount: 1, streakDays: 1,
    });
    expect(activity.result.current.today.find((item) => item.id === "due")?.count).toBe(1);
    stats.unmount();
    activity.unmount();
  });
});
