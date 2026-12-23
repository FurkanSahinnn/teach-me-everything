import type { ChatMessageRecord } from "@/lib/db/types";

/** Index of the question that opens the newest turn, or -1. */
export function lastTurnStart(messages: ChatMessageRecord[]): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m && m.role === "user" && !m.toolName) return i;
  }
  return -1;
}

export type RetryPlan = {
  question: ChatMessageRecord;
  history: ChatMessageRecord[];
  /** The answer being replaced; deleted only once the new one has content. */
  staleIds: string[];
};

/** Only the last turn can be retried: anything older has replies built on it. */
export function planRetry(messages: ChatMessageRecord[], messageId: string): RetryPlan | null {
  const start = lastTurnStart(messages);
  const question = messages[start];
  if (!question || messages.findIndex((m) => m.id === messageId) < start) return null;
  return {
    question,
    history: messages.slice(0, start),
    staleIds: messages.slice(start + 1).map((m) => m.id),
  };
}
