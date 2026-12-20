"use client";

import { ArrowLeft, ArrowRight, Check, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { PassageLink } from "@/components/obsidian/PassageLink";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import { presetIsKeyless, resolveChatCredentialForPreset } from "@/lib/ai/anthropic-credential";
import { findChatOption } from "@/lib/ai/model-options";
import { getPreset } from "@/lib/ai/providers/presets";
import { runQuizEval } from "@/lib/ai/quiz-eval";
import { finishQuizSession, getQuizSession, saveQuizAnswer, saveQuizOpenVerdict } from "@/lib/db/quiz-sessions";
import { answerForIndex, nextItem } from "@/lib/quiz/session";
import type { QuizSessionRecord } from "@/lib/quiz/types";
import { cn } from "@/lib/utils/cn";
import { findCustomEndpoint, usePrefs } from "@/stores/prefs";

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

function QuizAttempt({ session, onClose, onFinish }: { session: QuizSessionRecord; onClose: () => void; onFinish: () => void }) {
  const pick = useLocalePick();
  const locale = usePrefs((state) => state.locale);
  const [activeIndex, setActiveIndex] = useState(() => nextItem(session, 0) ?? session.items.length - 1);
  const [view, setView] = useState(locale);
  const [choices, setChoices] = useState<Record<number, number>>({});
  const [drafts, setDrafts] = useState<Record<number, string>>({});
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
  const nextIndex = nextItem(session, activeIndex + 1);

  useEffect(() => () => operation.current?.abort(), []);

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
    setActiveIndex(index);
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
        const modelId = usePrefs.getState().modelBindings.summary;
        const option = findChatOption(modelId);
        if (!option) throw new Error(pick("Değerlendirme modelini Ayarlar’dan seç.", "Choose an evaluation model in Settings."));
        const presetId = option.presetId;
        const baseUrl = (presetId.startsWith("custom:") ? findCustomEndpoint(presetId.slice(7))?.baseUrl : undefined) ?? getPreset(presetId)?.baseUrl ?? "";
        const credential = presetIsKeyless(presetId, baseUrl) ? { apiKey: "" } : await resolveChatCredentialForPreset(presetId);
        if (!credential) throw new Error(pick("Değerlendirme sağlayıcısı için Ayarlar’da bir anahtar ekle.", "Add a credential for the evaluation provider in Settings."));
        task.signal.throwIfAborted();
        const feedbackLocale = session.langMode === "en" ? "en"
          : session.langMode === "both" ? view
          : session.langMode ? "tr" : locale;
        const verdict = await runQuizEval({
          modelId,
          apiKey: credential.apiKey,
          ...(credential.authKind ? { authKind: credential.authKind } : {}),
          question: question ?? item.q,
          rubric: view === "en" ? item.rubricEn ?? item.rubric : item.rubric,
          userAnswer: text,
          locale: feedbackLocale,
          signal: task.signal,
        });
        task.signal.throwIfAborted();
        await saveQuizOpenVerdict(session.id, activeIndex, { text, answeredAt: timestamp }, verdict);
      }
    } catch (cause) {
      if (!task.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      operation.current = null;
      setBusy(false);
    }
  }

  async function proceed() {
    if (!checked || operation.current) return;
    if (nextIndex !== null) {
      goTo(nextIndex);
      return;
    }
    const task = new AbortController();
    operation.current = task;
    setBusy(true);
    setError(null);
    try {
      await finishQuizSession(session.id);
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
      {session.sourceId && item.sourceSection ? (
        <Link href={`/w/${session.workspaceId}/read/${session.sourceId}`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent-ink underline underline-offset-4">
          {item.sourceSection} <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
      {item.notePassage ? (
        <PassageLink workspaceId={session.workspaceId} passage={item.notePassage} className="mt-3" />
      ) : null}
    </div>
  ) : null;

  return (
    <section className="mx-auto max-w-3xl">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button size="sm" variant="ghost" onClick={onClose} className="shadow-none"><ArrowLeft className="size-4" aria-hidden /> {pick("Quiz’lere dön", "Back to quizzes")}</Button>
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
          {checked ? (
            <Button variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink" onClick={() => void proceed()} disabled={busy}>
              {nextIndex === null ? pick("Quiz’i bitir", "Finish quiz") : pick("Sonraki", "Next")} <ArrowRight className="size-4" aria-hidden />
            </Button>
          ) : (
            <Button variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink" onClick={() => void checkAnswer()} disabled={busy || (item.kind === "mcq" ? selectedIndex == null : !draft.trim())}>
              {busy ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
              {busy ? pick("Kontrol ediliyor…", "Checking…") : pick("Yanıtı kontrol et", "Check answer")}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
