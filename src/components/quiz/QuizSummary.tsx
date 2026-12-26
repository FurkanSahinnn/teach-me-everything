"use client";

import { ArrowLeft, Check, ClipboardCheck, FileText, Layers, Loader2, Minus, Plus, RotateCcw, X } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { GenerateBatchModal } from "@/components/flashcards/GenerateBatchModal";
import { PassageLink } from "@/components/obsidian/PassageLink";
import { SourcePassage } from "@/components/sources/SourcePassage";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { listFlashcardsByWorkspace } from "@/lib/db/flashcards";
import { countUngraded, createQuizSession, getQuizSession, gradedScore, makeQuizCards } from "@/lib/db/quiz-sessions";
import { isCardForQuestion, missedIndexes } from "@/lib/quiz/cards";
import { answerForIndex } from "@/lib/quiz/session";
import { mistakeQuestion } from "@/lib/study/tutor-question";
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
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const [reportOpen, setReportOpen] = useState(false);
  const [retried, setRetried] = useState(false);
  const [genChunks, setGenChunks] = useState<string[] | null>(null);
  const [grading, setGrading] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const workspaceId = session?.workspaceId;
  // Undefined while loading, so no "make a card" button flashes for a question that has one.
  const cards = useLiveQuery(async () => (workspaceId ? listFlashcardsByWorkspace(workspaceId) : undefined), [workspaceId]);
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
  const wrong = missedIndexes(session);
  const cardFor = (index: number) => cards?.find((card) => isCardForQuestion(card, sessionId, index, session.items[index]!));
  const withoutCard = cards ? wrong.filter((index) => !cardFor(index)) : [];

  async function makeCards(indexes: number[]) {
    if (saving) return;
    setSaving(true);
    try {
      const { added, decks } = await makeQuizCards(sessionId, indexes, { name: "Quiz kartları", nameEn: "Quiz cards" });
      if (added) {
        const names = decks.map((deck) => `“${pick(deck.name, deck.nameEn ?? deck.name)}”`).join(", ");
        toast({ variant: "success", title: pick(`${added} kart ${names} destesine eklendi`, `${added} card${added === 1 ? "" : "s"} added to ${names}`) });
      }
    } catch (cause) {
      toast({ variant: "error", title: pick("Kart oluşturulamadı", "Couldn’t make the card"), description: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  }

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
        ...(session.notesOrigin ? { notesOrigin: session.notesOrigin } : {}),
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
            {withoutCard.length ? (
              <Button size="sm" variant="ghost" className="border-accent-soft bg-paper text-accent-ink shadow-none" disabled={saving} onClick={() => void makeCards(withoutCard)}>
                <Layers className="size-4" aria-hidden /> {pick("Yanlışları karta çevir", "Make cards from missed questions")}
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
              <div key={index} className="rounded-xl border border-rule bg-paper-2">
              <details onToggle={(event) => { if (event.currentTarget.open) setOpened((current) => new Set(current).add(index)); }}>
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
                  {/* Looked up only for opened answers; a quiz can have many. */}
                  {opened.has(index) ? (
                    <SourcePassage
                      sourceId={session.sourceId}
                      chunkRef={item.sourceChunkId}
                      section={item.sourceSection}
                      madeAt={session.startedAt}
                      {...(answer?.correct === false ? { ask: { label: pick("Hatamı açıkla", "Explain my mistake"), draft: mistakeQuestion(item, answer, view, pick) } } : {})}
                    />
                  ) : null}
                  {item.notePassage ? <PassageLink workspaceId={session.workspaceId} passage={item.notePassage} /> : null}
                </div>
              </details>
              {answer?.correct === false && cards ? (
                <div className="flex justify-end border-t border-rule px-4 py-2">
                  {cardFor(index) ? (
                    <Link href={`/w/${session.workspaceId}/cards?card=${cardFor(index)!.id}`} className="inline-flex items-center gap-1.5 rounded-xs text-xs font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                      <Check className="size-3.5" aria-hidden /> {pick("Kartlarda", "In your cards")}
                    </Link>
                  ) : (
                    <Button size="sm" variant="ghost" className="shadow-none" disabled={saving} onClick={() => void makeCards([index])}>
                      <Plus className="size-4" aria-hidden /> {pick("Karta çevir", "Make a card")}
                    </Button>
                  )}
                </div>
              ) : null}
              </div>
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
