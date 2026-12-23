"use client";

import { ArrowLeft, Check, ClipboardCheck, FileText, Loader2, Minus, RotateCcw, X } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { GenerateBatchModal } from "@/components/flashcards/GenerateBatchModal";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { countUngraded, createQuizSession, getQuizSession, gradedScore } from "@/lib/db/quiz-sessions";
import { answerForIndex } from "@/lib/quiz/session";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";
import { gradeOpenAnswer } from "./grade-open-answer";
import { SessionReportModal } from "./SessionReportModal";

export function QuizSummary({ sessionId, onClose, onRetry }: { sessionId: string; onClose: () => void; onRetry: (id: string) => void }) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const locale = usePrefs((state) => state.locale);
  const session = useLiveQuery(async () => (await getQuizSession(sessionId)) ?? null, [sessionId]);
  const [view, setView] = useState(locale);
  const [mistakesOnly, setMistakesOnly] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [retried, setRetried] = useState(false);
  const [genChunks, setGenChunks] = useState<string[] | null>(null);
  const [grading, setGrading] = useState<number | null>(null);
  const gradeTask = useRef<AbortController | null>(null);
  useEffect(() => () => gradeTask.current?.abort(), []);
  if (session === undefined) return <Skeleton variant="rect" height={340} />;
  if (session === null) {
    return <Button size="sm" onClick={onClose}><ArrowLeft className="size-4" aria-hidden /> {pick("Quiz’lere dön", "Back to quizzes")}</Button>;
  }
  const rows = session.items.map((item, index) => ({ item, index, answer: answerForIndex(session, index) }));
  const missed = rows.filter(({ answer }) => answer?.correct !== true);
  const ungraded = countUngraded(session);
  const score = gradedScore(session);
  const correct = rows.length - missed.length;

  async function grade(index: number, submitted: { text: string; answeredAt: number }) {
    if (!session || grading !== null) return;
    const task = new AbortController();
    gradeTask.current = task;
    setGrading(index);
    try {
      await gradeOpenAnswer({ session, index, submitted, view, pick, signal: task.signal });
    } catch (cause) {
      if (!task.signal.aborted) toast({ variant: "error", title: pick("Değerlendirilemedi", "Grading failed"), description: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setGrading(null);
    }
  }

  async function retryMissed() {
    if (!session || missed.length === 0 || retried) return;
    setRetried(true);
    try {
      const retry = await createQuizSession({
        workspaceId: session.workspaceId,
        items: missed.map(({ item }) => item),
        ...(session.sourceId ? { sourceId: session.sourceId } : {}),
        ...(session.model ? { model: session.model } : {}),
        ...(session.langMode ? { langMode: session.langMode } : {}),
      });
      onRetry(retry.id);
    } catch (cause) {
      toast({ variant: "error", title: pick("Quiz başlatılamadı", "Couldn’t start quiz"), description: String(cause) });
      setRetried(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Button size="sm" variant="ghost" className="shadow-none" onClick={onClose}><ArrowLeft className="size-4" aria-hidden /> {pick("Quiz’lere dön", "Back to quizzes")}</Button>
      <header className="rounded-3xl border border-accent-soft bg-accent-wash p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-sm font-semibold text-accent-ink"><ClipboardCheck className="size-4" aria-hidden /> {pick("Quiz sonucu", "Quiz result")}</h1>
            <p className="mt-2 font-serif text-5xl tracking-tight text-ink tabular-nums">{score === undefined ? "—" : new Intl.NumberFormat(locale, { style: "percent" }).format(score)}</p>
            <p className="mt-2 text-sm text-ink-3">{pick(`${correct} / ${rows.length} doğru yanıt`, `${correct} of ${rows.length} correct`)}
              {ungraded ? pick(` · ${ungraded} değerlendirilmedi (yüzde yalnız değerlendirilenleri sayar)`, ` · ${ungraded} not graded (the percentage counts graded answers only)`) : null}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" className="shadow-none" onClick={() => setReportOpen(true)}>
              <FileText className="size-4" aria-hidden /> {pick("Detaylı rapor", "Detailed report")}
            </Button>
            {missed.length ? (
              <Button size="sm" variant="ghost" className="border-accent-soft bg-paper text-accent-ink shadow-none" disabled={retried} onClick={() => void retryMissed()}>
                <RotateCcw className="size-4" aria-hidden /> {pick("Eksikleri tekrar çöz", "Retry missed questions")}
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      <section aria-labelledby="quiz-review-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="quiz-review-heading" className="font-serif text-2xl text-ink">{pick("Cevapları incele", "Review answers")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {session.langMode === "both" ? (
              <SegmentedControl size="sm" value={view} onChange={setView}
                options={[{ value: "tr", label: "TR" }, { value: "en", label: "EN" }]} ariaLabel={pick("İçerik dili", "Content language")} />
            ) : null}
            {missed.length ? (
              <Button size="sm" variant="ghost" className={cn("shadow-none", mistakesOnly && "border-accent-soft bg-accent-wash text-accent-ink")} aria-pressed={mistakesOnly} onClick={() => setMistakesOnly((current) => !current)}>
                {pick("Sadece eksikler", "Missed only")}
              </Button>
            ) : null}
          </div>
        </div>
        <div className="space-y-2">
          {(mistakesOnly ? missed : rows).map(({ item, answer, index }) => {
            const isCorrect = answer?.correct === true;
            const options = item.kind === "mcq" ? item.choices.map((text, position) => view === "en" ? item.choicesEn?.[position] ?? text : text) : [];
            const response = answer?.kind === "open" ? answer.text : answer?.kind === "mcq" && answer.selectedIndex !== null ? options[answer.selectedIndex] : undefined;
            const feedback = item.kind === "mcq" ? (view === "en" ? item.explanationEn ?? item.explanation : item.explanation)
              : answer?.kind === "open" ? answer.feedback : undefined;
            return (
              <details key={index} className="rounded-xl border border-rule bg-paper-2">
                <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold leading-6 text-ink focus-visible:outline-2 focus-visible:outline-accent">
                  <span className="ml-2 inline-flex items-baseline gap-2">
                    <span className="text-xs text-ink-3 tabular-nums">{index + 1}.</span>
                    <span>{view === "en" ? item.qEn ?? item.q : item.q}</span>
                  </span>
                  <span className={cn("ml-2 inline-flex items-center gap-1 text-xs", isCorrect ? "text-ink-2" : "text-ink-3")}>
                    {isCorrect ? <Check className="size-3.5 text-ok" aria-hidden /> : answer?.correct === false ? <X className="size-3.5 text-err" aria-hidden /> : <Minus className="size-3.5 text-ink-3" aria-hidden />}
                    {isCorrect ? pick("Doğru", "Correct") : answer?.correct === false ? pick("Yanlış", "Incorrect") : pick("Değerlendirilmedi", "Not graded")}
                  </span>
                </summary>
                <div className="space-y-2 border-t border-rule px-4 py-3 text-sm leading-6 text-ink-2">
                  {response ? <p><strong>{pick("Yanıtın", "Your answer")}</strong> · {response}</p> : null}
                  {item.kind === "mcq" ? <p><strong>{pick("Doğru cevap", "Correct answer")}</strong> · {options[item.correctIndex]}</p> : null}
                  {feedback ? <p className="whitespace-pre-wrap">{feedback}</p> : null}
                  {answer?.kind === "open" && answer.correct === null ? (
                    <Button size="sm" variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink" disabled={grading !== null} onClick={() => void grade(index, answer)}>
                      {grading === index ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
                      {pick("Şimdi değerlendir", "Grade now")}
                    </Button>
                  ) : null}
                </div>
              </details>
            );
          })}
        </div>
      </section>
      {reportOpen ? (
        <SessionReportModal open sessionId={sessionId} onClose={() => setReportOpen(false)}
          {...(session.sourceId ? { onGenerateCards: (ids: string[]) => { setReportOpen(false); setGenChunks(ids); } } : {})}
        />
      ) : null}
      {genChunks && session.sourceId ? (
        <GenerateBatchModal open workspaceId={session.workspaceId} initialSourceId={session.sourceId} chunkIds={genChunks} mode="batch" onClose={() => setGenChunks(null)} />
      ) : null}
    </div>
  );
}
