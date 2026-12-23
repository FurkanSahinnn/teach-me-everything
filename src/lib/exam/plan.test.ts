import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FlashcardRecord } from "@/lib/db/types";
import type { QuizSessionRecord } from "@/lib/quiz/types";
import { buildExamPlan, daysUntil, effectiveNewLimit, type ExamPlanInput } from "./plan";

// A zone with daylight saving, so a day is not always 24 hours.
const zone = process.env.TZ;
beforeAll(() => { process.env.TZ = "Europe/Berlin"; });
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h).getTime();

let serial = 0;
function card(patch: Partial<FlashcardRecord> = {}): FlashcardRecord {
  serial += 1;
  return {
    id: `c${serial}`, workspaceId: "w", question: "Q", answer: "A", tags: [],
    ease: 2.5, interval: 0, repetitions: 0, dueAt: 0, lastReviewedAt: null, lastRating: null,
    reviewCount: 0, successCount: 0, againCount: 0, leech: false, lapses: 0,
    createdAt: serial, updatedAt: serial, ...patch,
  };
}
const unseen = (n: number): FlashcardRecord[] => Array.from({ length: n }, () => card());
const seen = (dueAt: number, patch: Partial<FlashcardRecord> = {}): FlashcardRecord =>
  card({ reviewCount: 1, successCount: 1, dueAt, ...patch });

function quiz(patch: Partial<QuizSessionRecord> = {}, correct: boolean[] = []): QuizSessionRecord {
  serial += 1;
  return {
    id: `q${serial}`, workspaceId: "w", startedAt: serial,
    items: correct.map(() => ({ kind: "mcq" as const, q: "Q", choices: ["a", "b", "c", "d"], correctIndex: 0 })),
    answers: correct.map((ok, itemIndex) => ({ kind: "mcq" as const, itemIndex, selectedIndex: ok ? 0 : 1, correct: ok, answeredAt: 1 })),
    ...patch,
  };
}

function plan(patch: Partial<ExamPlanInput> = {}) {
  const result = buildExamPlan({
    examDate: "2027-05-11", now: at(2027, 5, 1), cards: [], sessions: [],
    limits: { dailyNew: 5, dailyReview: 200 }, reviewedToday: { due: 0, fresh: 0 }, canQuiz: true,
    ...patch,
  });
  if (!result) throw new Error("no plan");
  return result;
}

describe("daysUntil", () => {
  it("counts local calendar days over clock changes, month and year ends", () => {
    expect(daysUntil("2027-03-29", at(2027, 3, 27, 23))).toBe(2);
    expect(daysUntil("2027-11-01", at(2027, 10, 30, 0))).toBe(2);
    expect(daysUntil("2027-03-01", at(2027, 2, 28))).toBe(1);
    expect(daysUntil("2028-03-01", at(2028, 2, 28))).toBe(2);
    expect(daysUntil("2027-01-01", at(2026, 12, 31, 23))).toBe(1);
    expect(daysUntil("2027-05-01", at(2027, 5, 1, 0))).toBe(0);
    expect(daysUntil("2027-04-30", at(2027, 5, 1))).toBe(-1);
  });

  it("rejects what is not a date", () => {
    expect(daysUntil("", at(2027, 5, 1))).toBeNull();
    expect(daysUntil("2027-02-30", at(2027, 5, 1))).toBeNull();
    expect(daysUntil("soon", at(2027, 5, 1))).toBeNull();
  });
});

describe("buildExamPlan: new cards", () => {
  it("spreads unseen cards so that the last three days stay free", () => {
    const result = plan({ cards: unseen(70), limits: { dailyNew: 5, dailyReview: 200 } });
    expect(result.daysLeft).toBe(10);
    expect(result.days.map((day) => day.newCards)).toEqual([10, 10, 10, 10, 10, 10, 10, 0, 0, 0]);
    expect(result.days.map((day) => day.revision)).toEqual([...Array(7).fill(false), true, true, true]);
    expect(result.days[0]!.date).toBe("2027-05-01");
    expect(result.days[9]!.date).toBe("2027-05-10");
    expect(result.today.newTarget).toBe(10);
  });

  it("offers the user's own limit when that is more than the plan needs", () => {
    const result = plan({ cards: unseen(30), limits: { dailyNew: 20, dailyReview: 200 } });
    expect(result.days.map((day) => day.newCards).slice(0, 3)).toEqual([20, 10, 0]);
    expect(result.warning).toBeNull();
  });

  it("rounds up and keeps today's number while the user studies", () => {
    const cards = [...unseen(66), ...Array.from({ length: 4 }, () => seen(at(2027, 5, 9)))];
    const result = plan({ cards, reviewedToday: { due: 0, fresh: 4 } });
    expect(result.today).toMatchObject({ newTarget: 10, newLeft: 6 });
  });

  it("spreads a missed day over the rest", () => {
    expect(plan({ cards: unseen(70), now: at(2027, 5, 3) }).today.newTarget).toBe(14);
  });

  it("keeps fewer revision days when the exam is close, so every card is seen", () => {
    const total = (examDate: string) => plan({ examDate, cards: unseen(40) }).days.map((day) => day.newCards);
    expect(total("2027-05-04")).toEqual([20, 20, 0]);
    expect(total("2027-05-03")).toEqual([40, 0]);
    expect(total("2027-05-02")).toEqual([40]);
  });

  it("warns when the plan needs more than the daily limit, and when even the maximum is not enough", () => {
    expect(plan({ cards: unseen(70) }).warning).toEqual({ needed: 10, limit: 5, tooMany: false });
    const flood = plan({ examDate: "2027-05-02", cards: unseen(300) });
    expect(flood.warning).toEqual({ needed: 300, limit: 5, tooMany: true });
    expect(flood.today.newTarget).toBe(200);
  });

  it("handles more days than cards", () => {
    const result = plan({ cards: unseen(2), limits: { dailyNew: 0, dailyReview: 200 } });
    expect(result.days.map((day) => day.newCards)).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("buildExamPlan: reviews", () => {
  it("counts due cards today within the limit, and later ones on the day they are due", () => {
    const cards = [seen(at(2027, 4, 20)), seen(at(2027, 5, 1, 9)), seen(at(2027, 5, 1, 18)), seen(at(2027, 5, 3, 8)), seen(at(2027, 6, 1))];
    const result = plan({ cards });
    // The 18:00 card is not waiting yet: the session would not offer it now, so it counts for tomorrow.
    expect(result.today).toMatchObject({ reviewTarget: 2, reviewLeft: 2 });
    expect(result.days.map((day) => day.reviews).slice(0, 4)).toEqual([2, 1, 1, 0]);
    expect(plan({ cards, limits: { dailyNew: 5, dailyReview: 1 } }).today.reviewTarget).toBe(1);
  });

  it("includes what was already reviewed today", () => {
    const result = plan({ cards: [seen(at(2027, 4, 20))], reviewedToday: { due: 3, fresh: 0 } });
    expect(result.today).toMatchObject({ reviewTarget: 4, reviewLeft: 1 });
  });
});

describe("buildExamPlan: quiz days", () => {
  it("asks for a quiz every third day and on each of the last three", () => {
    const quizDays = plan().days.filter((day) => day.quiz).map((day) => day.daysUntilExam);
    expect(quizDays).toEqual([9, 6, 3, 2, 1]);
  });

  it("marks today's quiz done once one is finished today", () => {
    const now = at(2027, 5, 2);
    const open = quiz({ startedAt: now });
    expect(plan({ now, sessions: [open] }).today).toMatchObject({ quiz: true, quizDone: false });
    expect(plan({ now, sessions: [{ ...open, finishedAt: now }] }).today.quizDone).toBe(true);
    expect(plan({ now, sessions: [{ ...open, finishedAt: at(2027, 5, 1) }] }).today.quizDone).toBe(false);
  });

  it("asks for no quiz without anything to make one from", () => {
    expect(plan({ canQuiz: false, now: at(2027, 5, 2) }).days.some((day) => day.quiz)).toBe(false);
  });
});

describe("buildExamPlan: weak topics", () => {
  it("groups forgotten cards and missed questions by source, else by deck", () => {
    const cards = [
      seen(0, { sourceId: "s1", deckId: "d1", leech: true }),
      seen(0, { deckId: "d2", reviewCount: 4, successCount: 1 }),
      seen(0, { sourceId: "s2" }),
      card({ sourceId: "s3" }),
    ];
    const sessions = [quiz({ sourceId: "s1" }, [false, false, true]), quiz({}, [false])];
    expect(plan({ cards, sessions }).weakTopics).toEqual([
      { kind: "source", id: "s1", weakCards: 1, missed: 2 },
      { kind: "deck", id: "d2", weakCards: 1, missed: 0 },
    ]);
  });
});

describe("buildExamPlan: edges", () => {
  it("has no schedule on the exam day or after it", () => {
    const today = plan({ examDate: "2027-05-01", cards: unseen(8) });
    expect(today).toMatchObject({ phase: "today", daysLeft: 0, days: [], warning: null });
    expect(today.today).toMatchObject({ newTarget: 5, quiz: false });
    const past = plan({ examDate: "2027-04-01", cards: unseen(8) });
    expect(past).toMatchObject({ phase: "past", days: [], warning: null });
    expect(past.daysLeft).toBeLessThan(0);
  });

  it("stays sensible without cards", () => {
    const result = plan();
    expect(result.cardCount).toBe(0);
    expect(result.today).toMatchObject({ newTarget: 0, reviewTarget: 0, revision: false });
    expect(result.days.every((day) => day.newCards === 0 && day.reviews === 0)).toBe(true);
  });

  it("is null for a broken date", () => {
    expect(buildExamPlan({ examDate: "x", now: 0, cards: [], sessions: [], limits: { dailyNew: 1, dailyReview: 1 }, reviewedToday: { due: 0, fresh: 0 }, canQuiz: true })).toBeNull();
  });
});

describe("effectiveNewLimit", () => {
  const limit = (examDate: string | undefined, cards: FlashcardRecord[], dailyNew = 5, reviewedFresh = 0) =>
    effectiveNewLimit({ examDate, now: at(2027, 5, 1), cards, dailyNew, reviewedFresh });

  it("is the user's limit without an exam ahead", () => {
    for (const date of [undefined, "bad", "2027-05-01", "2027-04-01"]) expect(limit(date, unseen(100))).toBe(5);
  });

  it("is the larger of the user's limit and the plan's need, up to the maximum", () => {
    expect(limit("2027-05-11", unseen(70))).toBe(10);
    expect(limit("2027-05-11", unseen(70), 30)).toBe(30);
    expect(limit("2027-05-02", unseen(500))).toBe(200);
  });

  it("is zero in the revision days", () => {
    expect(limit("2027-05-04", [seen(0)], 20)).toBe(0);
    expect(limit("2027-05-04", [], 20)).toBe(0);
    expect(limit("2027-05-05", [seen(0)], 20)).toBe(20);
  });

  it("still offers cards that were never seen in the last days", () => {
    expect(limit("2027-05-02", unseen(3))).toBe(5);
  });
});

describe("buildExamPlan: a date far ahead", () => {
  it("lists only the first 60 days and counts the rest", () => {
    const result = plan({ examDate: "9999-12-31", cards: unseen(3) });
    expect(result.days).toHaveLength(60);
    expect(result.moreDays).toBe(result.daysLeft - 60);
    expect(plan().moreDays).toBe(0);
  });
});
