import { create } from "zustand";

/** A question prepared on another page for the chat next to a source. */
export type TutorQuestion = { sourceId: string; draft: string; quote?: string };

type TutorQuestionState = {
  pending: TutorQuestion | null;
  setPending: (next: TutorQuestion | null) => void;
};

// Kept in memory only: the text must not end up in the URL or in the browser
// history, and after a reload an unsent draft is gone like any other draft.
export const useTutorQuestion = create<TutorQuestionState>((set) => ({
  pending: null,
  setPending: (pending) => set({ pending }),
}));

export function pendingTutorQuestion(sourceId: string): TutorQuestion | null {
  const { pending } = useTutorQuestion.getState();
  return pending?.sourceId === sourceId ? pending : null;
}
