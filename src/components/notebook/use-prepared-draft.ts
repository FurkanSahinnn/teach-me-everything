"use client";

import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { pendingTutorQuestion, useTutorQuestion } from "@/stores/tutor-question";

/**
 * The composer text of a source's chat. Starts with the question another page
 * prepared ("Explain my mistake"), which the user can still edit; only the
 * user sends it.
 */
export function usePreparedDraft(
  sourceId: string,
  composerRef: RefObject<HTMLTextAreaElement | null>,
  /** The composer is disabled, and so cannot take focus, until the source loads. */
  ready: boolean,
): [string, Dispatch<SetStateAction<string>>] {
  const [draft, setDraft] = useState(() => pendingTutorQuestion(sourceId)?.draft ?? "");
  const toFocus = useRef(draft !== "");
  useEffect(() => {
    if (pendingTutorQuestion(sourceId)) useTutorQuestion.getState().setPending(null);
  }, [sourceId]);
  useEffect(() => {
    if (!ready || !toFocus.current) return;
    toFocus.current = false;
    composerRef.current?.focus({ preventScroll: true });
  }, [ready, composerRef]);
  return [draft, setDraft];
}
