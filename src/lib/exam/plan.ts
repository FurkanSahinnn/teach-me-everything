import type { FlashcardRecord } from "@/lib/db/types";
import type { QuizSessionRecord } from "@/lib/quiz/types";
import { buildSession } from "@/lib/srs/session";
import { SRS_LIMIT_MAX } from "@/stores/prefs";
import { isWeak, RECENT_QUIZ_SESSIONS, weaknessScore } from "./weakness";

/** The last days before an exam are kept free of new cards. */
const REVISION_DAYS = 3;
const QUIZ_EVERY = 3;
/** A mistyped year must not build thousands of days. */
const LISTED_DAYS = 60;

export type ExamPlanInput = {
  /** `YYYY-MM-DD`, local date. */
  examDate: string;
  now: number;
  /** This workspace's cards and quiz sessions only. */
  cards: FlashcardRecord[];
  sessions: QuizSessionRecord[];
  limits: { dailyNew: number; dailyReview: number };
  /** What `countReviewsForDay` returned for today. */
  reviewedToday: { due: number; fresh: number };
  /** Whether there is anything a quiz could be made from. */
  canQuiz: boolean;
};

export type ExamDay = {
  date: string;
  daysUntilExam: number;
  newCards: number;
  reviews: number;
  quiz: boolean;
  revision: boolean;
};

export type ExamToday = {
  /** Done today plus what the review session still offers. */
  newTarget: number;
  newLeft: number;
  reviewTarget: number;
  reviewLeft: number;
  quiz: boolean;
  quizDone: boolean;
  revision: boolean;
};

export type WeakTopic = { kind: "source" | "deck"; id: string; weakCards: number; missed: number };

export type ExamPlan = {
  phase: "ahead" | "today" | "past";
  /** Negative once the exam has passed. */
  daysLeft: number;
  cardCount: number;
  today: ExamToday;
  /** Today through the day before the exam, at most the first 60. */
  days: ExamDay[];
  /** Days before the exam that `days` leaves out. */
  moreDays: number;
  /** Weakest first. */
  weakTopics: WeakTopic[];
  /** Set when the plan needs more new cards a day than the user's limit. */
  warning: { needed: number; limit: number; tooMany: boolean } | null;
};

/** A calendar day as a whole number, so clock changes cannot stretch a day. */
const dayNumber = (year: number, month: number, day: number): number =>
  Date.UTC(year, month, day) / 86_400_000;

function localDay(time: number): number {
  const date = new Date(time);
  return dayNumber(date.getFullYear(), date.getMonth(), date.getDate());
}

const dayKey = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);

/** Local calendar days from today to the date; null when it is not a date. */
export function daysUntil(examDate: string, now: number): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(examDate);
  if (!match) return null;
  const day = dayNumber(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  // Date.UTC rolls 30 February over into March.
  return dayKey(day) === examDate ? day - localDay(now) : null;
}

/**
 * New cards a day that get every unseen card introduced before the exam.
 * Three days stay free for revision; from three days out that shrinks, so a
 * card that was never seen is still shown.
 */
function neededPerDay(unseen: number, days: number): number {
  const revision = days > REVISION_DAYS ? REVISION_DAYS : Math.floor(days / 2);
  return Math.ceil(unseen / (days - revision));
}

function limitFor(unseen: number, days: number, dailyNew: number): number {
  if (unseen === 0 && days <= REVISION_DAYS) return 0;
  return Math.min(SRS_LIMIT_MAX, Math.max(dailyNew, neededPerDay(unseen, days)));
}

const countUnseen = (cards: FlashcardRecord[]): number =>
  cards.filter((card) => card.reviewCount === 0).length;

/**
 * Today's new-card limit of one workspace. Callers subtract `reviewedFresh`
 * from it, exactly as they do with the user's own limit.
 */
export function effectiveNewLimit(input: {
  examDate: string | undefined;
  now: number;
  /** This workspace's cards. */
  cards: FlashcardRecord[];
  reviewedFresh: number;
  dailyNew: number;
}): number {
  const days = input.examDate ? daysUntil(input.examDate, input.now) : null;
  if (days === null || days < 1) return input.dailyNew;
  // Counting today's cards as unseen keeps the number still while the user studies.
  return limitFor(countUnseen(input.cards) + input.reviewedFresh, days, input.dailyNew);
}

function weakTopics(cards: FlashcardRecord[], sessions: QuizSessionRecord[]): WeakTopic[] {
  const topics = new Map<string, WeakTopic & { score: number }>();
  const topic = (kind: WeakTopic["kind"], id: string) => {
    const key = `${kind}:${id}`;
    const entry = topics.get(key) ?? { kind, id, weakCards: 0, missed: 0, score: 0 };
    topics.set(key, entry);
    return entry;
  };
  for (const card of cards.filter(isWeak)) {
    const entry = card.sourceId ? topic("source", card.sourceId) : card.deckId ? topic("deck", card.deckId) : null;
    if (!entry) continue;
    entry.weakCards += 1;
    entry.score += weaknessScore(card);
  }
  const recent = [...sessions].sort((a, b) => b.startedAt - a.startedAt).slice(0, RECENT_QUIZ_SESSIONS);
  for (const session of recent) {
    const missed = session.answers.filter((answer) => answer.correct === false).length;
    if (session.sourceId && missed > 0) topic("source", session.sourceId).missed += missed;
  }
  return [...topics.values()]
    .sort((a, b) => b.weakCards + b.missed - (a.weakCards + a.missed) || b.score - a.score)
    .map(({ kind, id, weakCards, missed }) => ({ kind, id, weakCards, missed }));
}

const isQuizDay = (daysUntilExam: number): boolean =>
  daysUntilExam <= REVISION_DAYS || daysUntilExam % QUIZ_EVERY === 0;

export function buildExamPlan(input: ExamPlanInput): ExamPlan | null {
  const { examDate, now, cards, sessions, limits, reviewedToday, canQuiz } = input;
  const daysLeft = daysUntil(examDate, now);
  if (daysLeft === null) return null;
  const phase = daysLeft > 0 ? "ahead" : daysLeft === 0 ? "today" : "past";
  const todayNumber = localDay(now);
  const unseen = countUnseen(cards);
  const atStartOfDay = unseen + reviewedToday.fresh;
  const newLimit = effectiveNewLimit({ examDate, now, cards, reviewedFresh: reviewedToday.fresh, dailyNew: limits.dailyNew });
  // The same builder and limits as the review session, so the numbers agree.
  const session = buildSession({
    cards,
    now,
    dueLimit: Math.max(0, limits.dailyReview - reviewedToday.due),
    newLimit: Math.max(0, newLimit - reviewedToday.fresh),
  });
  const quizDone = sessions.some((quiz) => quiz.finishedAt !== undefined && localDay(quiz.finishedAt) === todayNumber);
  const today: ExamToday = {
    newTarget: reviewedToday.fresh + session.newCount,
    newLeft: session.newCount,
    reviewTarget: reviewedToday.due + session.dueCount,
    reviewLeft: session.dueCount,
    quiz: canQuiz && daysLeft > 0 && isQuizDay(daysLeft),
    quizDone,
    revision: daysLeft > 0 && daysLeft <= REVISION_DAYS && atStartOfDay === 0 && cards.length > 0,
  };

  // Forecast of reviews: each seen card once, on the day it is due now. It
  // ignores that reviewing reschedules a card (short intervals come back
  // again), that new cards return as reviews in the following days, and that
  // cards over the daily review limit carry over.
  const forecast = new Map<number, number>();
  for (const card of cards) {
    if (card.reviewCount === 0 || card.dueAt <= now) continue;
    const day = Math.max(todayNumber + 1, localDay(card.dueAt));
    forecast.set(day, (forecast.get(day) ?? 0) + 1);
  }

  const days: ExamDay[] = [];
  let remaining = unseen - today.newLeft;
  for (let offset = 0; offset < Math.min(daysLeft, LISTED_DAYS); offset++) {
    const daysUntilExam = daysLeft - offset;
    let newCards = today.newTarget;
    let revision = today.revision;
    if (offset > 0) {
      newCards = Math.min(remaining, limitFor(remaining, daysUntilExam, limits.dailyNew));
      revision = cards.length > 0 && remaining === 0 && daysUntilExam <= REVISION_DAYS;
      remaining -= newCards;
    }
    days.push({
      date: dayKey(todayNumber + offset),
      daysUntilExam,
      newCards,
      reviews: offset === 0 ? today.reviewTarget : Math.min(limits.dailyReview, forecast.get(todayNumber + offset) ?? 0),
      quiz: canQuiz && isQuizDay(daysUntilExam),
      revision,
    });
  }

  const needed = daysLeft > 0 && atStartOfDay > 0 ? neededPerDay(atStartOfDay, daysLeft) : 0;
  return {
    phase,
    daysLeft,
    cardCount: cards.length,
    today,
    days,
    moreDays: Math.max(0, daysLeft - days.length),
    weakTopics: weakTopics(cards, sessions),
    warning: needed > limits.dailyNew ? { needed, limit: limits.dailyNew, tooMany: needed > SRS_LIMIT_MAX } : null,
  };
}
