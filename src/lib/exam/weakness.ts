import type { FlashcardRecord } from "@/lib/db/types";

// Shared by the tutor's performance context and the exam plan, so both call the
// same cards weak.

export const RECENT_QUIZ_SESSIONS = 10;

// A "weak" card is one the learner is struggling with: a flagged leech, or a
// card that has been reviewed at least twice with a success ratio under 60%,
// or one that has lapsed at least twice. Cards never reviewed are excluded —
// they are unknown, not weak.
export function weaknessScore(card: FlashcardRecord): number {
  if (card.reviewCount === 0) return 0;
  const failures = card.reviewCount - card.successCount;
  const failRatio = failures / card.reviewCount;
  const lapses = card.lapses ?? 0;
  // Higher = weaker. Leech dominates, then fail ratio, then raw lapse count.
  return (card.leech ? 100 : 0) + failRatio * 50 + lapses;
}

export function isWeak(card: FlashcardRecord): boolean {
  if (card.reviewCount === 0) return false;
  if (card.leech) return true;
  const failures = card.reviewCount - card.successCount;
  const failRatio = failures / card.reviewCount;
  if (card.reviewCount >= 2 && failRatio >= 0.4) return true;
  if ((card.lapses ?? 0) >= 2) return true;
  return false;
}
