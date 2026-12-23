import { useCallback, useEffect, useRef, useState } from "react";
import { updateLessonNote } from "@/lib/db/study";

export type AutosaveStatus = "idle" | "saving" | "saved" | "error";

type Draft = { lessonNoteId: string; value: string };

const SAVE_DELAY_MS = 1000;
const SAVED_LABEL_MS = 1500;

/**
 * Debounced lesson-note saving. Each draft carries the id of the lesson it was
 * typed in, so a late or flushed save cannot land on another lesson.
 */
export function useLessonAutosave(onError: (error: unknown) => void): {
  status: AutosaveStatus;
  schedule: (lessonNoteId: string, value: string) => void;
  flush: () => Promise<void>;
  unsaved: (lessonNoteId: string) => string | undefined;
  reset: () => void;
} {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const draftRef = useRef<Draft | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  });

  const flush = useCallback(async (): Promise<void> => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const draft = draftRef.current;
    if (!draft) return;
    draftRef.current = null;
    try {
      await updateLessonNote(draft.lessonNoteId, { contentMarkdown: draft.value });
      // Newer typing keeps the label on "saving".
      if (draftRef.current) return;
      setStatus("saved");
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => setStatus("idle"), SAVED_LABEL_MS);
    } catch (error) {
      draftRef.current ??= draft;
      setStatus("error");
      onErrorRef.current(error);
    }
  }, []);

  const schedule = useCallback(
    (lessonNoteId: string, value: string): void => {
      // A draft left over from another lesson is written before it is replaced.
      if (draftRef.current && draftRef.current.lessonNoteId !== lessonNoteId) void flush();
      draftRef.current = { lessonNoteId, value };
      if (timerRef.current) clearTimeout(timerRef.current);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      setStatus("saving");
      timerRef.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush],
  );

  const unsaved = useCallback(
    (lessonNoteId: string) =>
      draftRef.current?.lessonNoteId === lessonNoteId ? draftRef.current.value : undefined,
    [],
  );
  const reset = useCallback(() => setStatus("idle"), []);

  useEffect(
    () => () => {
      void flush();
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    },
    [flush],
  );

  return { status, schedule, flush, unsaved, reset };
}
