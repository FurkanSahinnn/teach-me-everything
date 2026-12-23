import { describe, expect, it } from "vitest";
import { isUntouchedOutline, lessonNeighbors, planProgress, statusAfterUndo } from "./plan";
import type { CurriculumItemRecord, CurriculumItemStatus } from "./types";

function item(id: string, status: CurriculumItemStatus): CurriculumItemRecord {
  return {
    id,
    workspaceId: "ws",
    curriculumId: "cur",
    order: 0,
    title: id,
    objective: "",
    sourceRefs: [],
    prerequisites: [],
    status,
    estimatedMinutes: 20,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("planProgress", () => {
  it("counts done lessons and picks the lesson already started before an untouched one", () => {
    const progress = planProgress([item("a", "done"), item("b", "not_started"), item("c", "active")]);
    expect(progress).toMatchObject({ total: 3, done: 1, percent: 33 });
    expect(progress.next?.id).toBe("c");
  });

  it("has no next lesson when everything is done or skipped", () => {
    const progress = planProgress([item("a", "done"), item("b", "skipped")]);
    expect(progress).toMatchObject({ total: 1, done: 1, percent: 100, next: undefined });
  });

  it("is zero for an empty plan", () => {
    expect(planProgress([])).toMatchObject({ total: 0, done: 0, percent: 0, next: undefined });
  });
});

describe("lessonNeighbors", () => {
  it("returns the previous and next lesson in order", () => {
    const list = [item("a", "done"), item("b", "active"), item("c", "not_started")];
    expect(lessonNeighbors(list, "a")).toEqual({ previous: undefined, next: list[1] });
    expect(lessonNeighbors(list, "b")).toEqual({ previous: list[0], next: list[2] });
    expect(lessonNeighbors(list, "zzz")).toEqual({ previous: undefined, next: undefined });
  });
});

describe("statusAfterUndo", () => {
  it("goes back to in progress only when the lesson was opened", () => {
    expect(statusAfterUndo(true)).toBe("active");
    expect(statusAfterUndo(false)).toBe("not_started");
  });
});

describe("isUntouchedOutline", () => {
  const outline = { modelId: "local-draft", createdAt: 5, updatedAt: 5 };

  it("is true only for an automatic outline nobody edited or asked questions on", () => {
    expect(isUntouchedOutline(outline, false)).toBe(true);
    expect(isUntouchedOutline({ ...outline, updatedAt: 6 }, false)).toBe(false);
    expect(isUntouchedOutline({ ...outline, modelId: "claude" }, false)).toBe(false);
    expect(isUntouchedOutline(outline, true)).toBe(false);
  });
});
