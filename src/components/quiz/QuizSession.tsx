"use client";

import { ArrowLeft, ArrowRight, Check, Loader2, X } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { PassageLink } from "@/components/obsidian/PassageLink";
import { SourcePassage } from "@/components/sources/SourcePassage";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { countUngraded, finishQuizSession, getQuizSession, saveQuizAnswer } from "@/lib/db/quiz-sessions";
import { answerForIndex, nextItem } from "@/lib/quiz/session";
import type { QuizSessionRecord } from "@/lib/quiz/types";
import { mistakeQuestion } from "@/lib/study/tutor-question";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";
import { gradeOpenAnswer } from "./grade-open-answer";

export function QuizSession({ sessionId, onClose, onFinish }: { sessionId: string; onClose: () => void; onFinish: () => void }) {
  const pick = useLocalePick();
  const session = useLiveQuery(async () => (await getQuizSession(sessionId)) ?? null, [sessionId]);
  if (session === undefined) return <Skeleton variant="rect" height={360} />;
  if (session === null || session.items.length === 0) {
    return (
      <div className="rounded-2xl border border-rule bg-paper-2 p-6">
        <p className="mb-4 text-sm text-ink">{pick("Bu quiz’de soru bulunamadı.", "No questions were found for this quiz.")}</p>
        <Button size="sm" onClick={onClose}>{pick("Quiz’lere dön", "Back to quizzes")}</Button>
      </div>
    );
  }
  return <QuizAttempt key={sessionId} session={session} onClose={onClose} onFinish={onFinish} />;
}

/**
 * Store written drafts as "not graded" so leaving them behind cannot lose them.
 * Reads the stored attempt instead of the rendered one, because this also runs
 * after unmount.
 */
async function storeDrafts(sessionId: string, drafts: Record<number, string>): Promise<void> {
  let failure: unknown;
  for (const [key, value] of Object.entries(drafts)) {
    const index = Number(key);
    const text = value.trim();
    if (!text) continue;
    try {
      const session = await getQuizSession(sessionId);
      // Deleted or finished: nothing may be written any more.
      if (!session || session.finishedAt !== undefined) return;
      const saved = answerForIndex(session, index);
      if (saved && (saved.kind !== "open" || saved.correct !== null || saved.text === text)) continue;
      await saveQuizAnswer(sessionId, index, { kind: "open", text });
    } catch (cause) {
      // Keep going: one failed question must not drop the others.
      failure = cause;
    }
  }
  if (failure !== undefined) throw failure;
}

function QuizAttempt({ session, onClose, onFinish }: { session: QuizSessionRecord; onClose: () => void; onFinish: () => void }) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const locale = usePrefs((state) => state.locale);
  const [activeIndex, setActiveIndex] = useState(() => nextItem(session, 0) ?? session.items.length - 1);
  const [view, setView] = useState(locale);
  const [choices, setChoices] = useState<Record<number, number>>({});
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  // Stored by navigating away, never sent for checking: still to be answered.
  const [unsubmitted, setUnsubmitted] = useState<ReadonlySet<number>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusQuestion = useRef(false);
  const item = session.items[activeIndex];
  const answer = answerForIndex(session, activeIndex);
  const checked = answer !== undefined && answer.correct !== null;
  const checkedCount = session.answers.filter((entry) => entry.correct !== null).length;
  const selectedIndex = answer?.kind === "mcq" ? answer.selectedIndex : choices[activeIndex];
  const draft = drafts[activeIndex] ?? (answer?.kind === "open" ? answer.text : "");
  const question = view === "en" ? item?.qEn ?? item?.q : item?.q;
  // An open answer that was submitted but has no verdict yet.
  const pending = answer !== undefined && answer.correct === null && !unsubmitted.has(activeIndex);
  const ungraded = countUngraded(session);
  const done = checked || pending;
  // Pending answers are not revisited automatically: the user chose to move on
  // and can still return through the question list.
  const nextIndex = [...session.items.keys()]
    .map((offset) => (activeIndex + 1 + offset) % session.items.length)
    .find((index) => index !== activeIndex && (unsubmitted.has(index) || !answerForIndex(session, index))) ?? null;

  useEffect(() => () => operation.current?.abort(), []);

  // A sidebar link unmounts the quiz without asking, so the cleanup needs the
  // latest drafts without re-running (and saving) on every keystroke.
  const unmountSave = useRef({ drafts, failed: (() => {}) as (cause: unknown) => void });
  useEffect(() => {
    unmountSave.current = {
      drafts,
      failed: (cause) =>
        toast({
          variant: "error",
          title: pick("Quiz taslağı kaydedilemedi", "The quiz draft could not be saved"),
          description: cause instanceof Error ? cause.message : String(cause),
        }),
    };
  });
  useEffect(
    () => () => {
      const { drafts: latest, failed } = unmountSave.current;
      void storeDrafts(session.id, latest).catch(failed);
    },
    [session.id],
  );

  useEffect(() => {
    if (focusQuestion.current) {
      heading.current?.focus();
      focusQuestion.current = false;
    }
  }, [activeIndex]);

  function goTo(index: number) {
    if (operation.current || index === activeIndex) return;
    focusQuestion.current = true;
    setError(null);
    keepDraft(activeIndex);
    setActiveIndex(index);
  }

  function keepDraft(index: number) {
    const text = drafts[index];
    if (!text?.trim()) return;
    if (!answerForIndex(session, index)) setUnsubmitted((current) => new Set(current).add(index));
    void storeDrafts(session.id, { [index]: text }).catch((cause: unknown) => {
      const reason = cause instanceof Error ? cause.message : String(cause);
      setError(pick(`Soru ${index + 1} taslağı kaydedilemedi: ${reason}`, `The draft for question ${index + 1} could not be saved: ${reason}`));
    });
  }

  async function checkAnswer() {
    if (!item || checked || operation.current) return;
    const task = new AbortController();
    operation.current = task;
    setBusy(true);
    setError(null);
    try {
      if (item.kind === "mcq") {
        if (selectedIndex == null) return;
        await saveQuizAnswer(session.id, activeIndex, { kind: "mcq", selectedIndex });
      } else {
        const text = draft.trim();
        if (!text) return;
        const timestamp = await saveQuizAnswer(session.id, activeIndex, { kind: "open", text });
        setUnsubmitted((current) => new Set([...current].filter((index) => index !== activeIndex)));
        await gradeOpenAnswer({ session, index: activeIndex, submitted: { text, answeredAt: timestamp }, view, pick, signal: task.signal });
      }
    } catch (cause) {
      if (!task.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      operation.current = null;
      setBusy(false);
    }
  }

  async function close() {
    try {
      // Every unsubmitted draft, not only the visible one.
      await storeDrafts(session.id, drafts);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function proceed() {
    if (!done || operation.current) return;
    try {
      await storeDrafts(session.id, drafts);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    if (nextIndex !== null) {
      goTo(nextIndex);
      return;
    }
    // A second click may have started finishing while the drafts were stored.
    if (operation.current) return;
    const task = new AbortController();
    operation.current = task;
    setBusy(true);
    setError(null);
    try {
      await finishQuizSession(session.id, undefined, { allowUngraded: true });
      if (!task.signal.aborted) onFinish();
    } catch (cause) {
      if (!task.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      operation.current = null;
      setBusy(false);
    }
  }

  if (!item) return null;

  const result = checked && answer ? (
    <div role="status" className={cn("rounded-2xl border p-4", answer.correct ? "border-ok/35 bg-ok/10" : "border-err/30 bg-err/10")}>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
        {answer.correct ? <Check className="size-4 text-ok" aria-hidden /> : <X className="size-4 text-err" aria-hidden />}
        {answer.correct ? pick("Doğru", "Correct") : pick("Yanlış", "Incorrect")}
      </h2>
      {item.kind === "mcq" ? (
        <div className="mt-2 space-y-2 text-sm leading-6 text-ink-2">
          {!answer.correct ? <p>{pick("Doğru cevap", "Correct answer") + " · " + ((view === "en" ? item.choicesEn?.[item.correctIndex] : undefined) ?? item.choices[item.correctIndex])}</p> : null}
          {(view === "en" ? item.explanationEn ?? item.explanation : item.explanation) ? <p>{view === "en" ? item.explanationEn ?? item.explanation : item.explanation}</p> : null}
        </div>
      ) : answer.kind === "open" && answer.feedback ? (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink-2">{answer.feedback}</p>
      ) : null}
      <SourcePassage
        key={activeIndex}
        sourceId={session.sourceId}
        chunkRef={item.sourceChunkId}
        section={item.sourceSection}
        madeAt={session.startedAt}
        {...(answer.correct ? {} : { ask: { label: pick("Hatamı açıkla", "Explain my mistake"), draft: mistakeQuestion(item, answer, view, pick) } })}
        className="mt-3"
      />
      {item.notePassage ? (
        <PassageLink workspaceId={session.workspaceId} passage={item.notePassage} className="mt-3" />
      ) : null}
    </div>
  ) : null;

  return (
    <section className="mx-auto max-w-3xl">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button size="sm" variant="ghost" onClick={() => void close()} disabled={busy} className="shadow-none"><ArrowLeft className="size-4" aria-hidden /> {pick("Quiz’lere dön", "Back to quizzes")}</Button>
        {session.langMode === "both" ? (
          <SegmentedControl size="sm" value={view} onChange={setView} disabled={busy}
            options={[{ value: "tr", label: "TR" }, { value: "en", label: "EN" }]}
            ariaLabel={pick("İçerik dili", "Content language")}
          />
        ) : null}
      </header>
      <div className="mb-4">
        <div className="mb-2 flex flex-wrap justify-between gap-2 text-sm text-ink-3 tabular-nums">
          <span className="font-semibold text-ink">{pick("Soru", "Question")} {activeIndex + 1} / {session.items.length}</span>
          <span>{pick(`${checkedCount} yanıt kontrol edildi`, `${checkedCount} answers checked`)}</span>
        </div>
        <progress className="study-progress" value={checkedCount} max={session.items.length} aria-label={pick("Quiz ilerlemesi", "Quiz progress")} />
        <nav aria-label={pick("Quiz soruları", "Quiz questions")} className="mt-3 flex flex-wrap gap-1.5">
          {session.items.map((_, index) => {
            const entry = answerForIndex(session, index);
            const complete = entry?.correct !== undefined && entry.correct !== null;
            return (
              <button type="button" key={index} onClick={() => goTo(index)} disabled={busy} aria-current={index === activeIndex || undefined}
                className={cn("grid size-9 place-items-center rounded-lg border text-xs font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60",
                  index === activeIndex ? "border-accent bg-accent-wash text-accent-ink" : complete ? "border-rule bg-paper-3 text-ink" : "border-rule bg-paper text-ink-3 hover:border-accent",
                )}
                aria-label={pick(`Soru ${index + 1}${complete ? ", kontrol edildi" : ""}`, `Question ${index + 1}${complete ? ", checked" : ""}`)}
              >
                {index + 1}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-5 rounded-3xl border border-rule bg-paper-2 p-5 sm:p-7">
        <h1 ref={heading} id="quiz-question" tabIndex={-1} className="text-pretty font-serif text-[clamp(1.5rem,4vw,2.15rem)] leading-tight tracking-tight text-ink focus:outline-none">{question}</h1>
        {item.kind === "mcq" ? (
          <fieldset aria-labelledby="quiz-question" disabled={busy || checked} className="grid gap-2">
            {item.choices.map((choice, index) => {
              const isSelected = selectedIndex === index;
              const isCorrectChoice = checked && item.correctIndex === index;
              return (
                <label key={index} className={cn(
                  "flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2.5 text-sm leading-6 text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent",
                  checked ? "cursor-default" : "cursor-pointer hover:border-accent",
                  isCorrectChoice ? "border-ok/55 bg-ok/10" : checked && isSelected ? "border-err/50 bg-err/10" : isSelected ? "border-accent bg-accent-wash" : "border-rule bg-paper",
                )}>
                  <input type="radio" name="quiz-choice" checked={isSelected} onChange={() => setChoices((current) => ({ ...current, [activeIndex]: index }))} className="size-4 shrink-0 accent-accent" />
                  <span className="min-w-0 break-words">{view === "en" ? item.choicesEn?.[index] ?? choice : choice}</span>
                </label>
              );
            })}
          </fieldset>
        ) : (
          <label className="block text-sm font-semibold text-ink">
            <span className="mb-2 block">{pick("Yanıtın", "Your answer")}</span>
            <textarea
              rows={5} maxLength={6000} value={draft} readOnly={checked} disabled={busy}
              onChange={(event) => setDrafts((current) => ({ ...current, [activeIndex]: event.target.value }))}
              className="w-full resize-y rounded-xl border border-rule-strong bg-paper p-3 text-base font-normal leading-7 text-ink focus-visible:outline-2 focus-visible:outline-accent"
              placeholder={pick("Kendi sözlerinle açıkla…", "Explain in your own words…")}
            />
          </label>
        )}
        {result}
        {error ? <p role="alert" className="rounded-xl border border-err/30 bg-err/10 p-3 text-sm text-ink">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rule pt-4">
          {pending && !busy ? (
            <Button variant="ghost" onClick={() => void proceed()}>
              {nextIndex === null ? pick("Değerlendirmeden bitir", "Finish without grading") : pick("Değerlendirmeden devam et", "Continue without grading")}
            </Button>
          ) : null}
          {checked ? (
            <Button variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink" onClick={() => void proceed()} disabled={busy}>
              {nextIndex !== null ? pick("Sonraki", "Next") : ungraded ? pick("Değerlendirmeden bitir", "Finish without grading") : pick("Quiz’i bitir", "Finish quiz")} <ArrowRight className="size-4" aria-hidden />
            </Button>
          ) : (
            <Button variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink" onClick={() => void checkAnswer()} disabled={busy || (item.kind === "mcq" ? selectedIndex == null : !draft.trim())}>
              {busy ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
              {busy ? pick("Kontrol ediliyor…", "Checking…") : pending ? pick("Değerlendirmeyi yeniden dene", "Retry grading") : pick("Yanıtı kontrol et", "Check answer")}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
