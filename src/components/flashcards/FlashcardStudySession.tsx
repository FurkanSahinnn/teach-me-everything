"use client";

import { ArrowLeft, Check, Layers, Pencil, RotateCcw, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PassageLink } from "@/components/obsidian/PassageLink";
import { SourcePassage } from "@/components/sources/SourcePassage";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { buildClozeCards, clozeParts } from "@/lib/cloze/cloze";
import { applyReview, revertReview, type ApplyReviewResult } from "@/lib/db/flashcards";
import type { FlashcardRecord, Rating } from "@/lib/db/types";
import { computeSm2, formatNextDue, isLeech } from "@/lib/srs/sm2";
import { cardQuestion } from "@/lib/study/tutor-question";
import { usePrefs } from "@/stores/prefs";
import { CardText } from "./CardText";
import { FlashcardEditModal } from "./FlashcardEditModal";
import { LeechBadge } from "./LeechBadge";

const RATINGS = [
  { value: "again", tr: "Yeniden", en: "Again", shortcut: "1" },
  { value: "hard", tr: "Zor", en: "Hard", shortcut: "2" },
  { value: "good", tr: "İyi", en: "Good", shortcut: "3" },
  { value: "easy", tr: "Kolay", en: "Easy", shortcut: "4" },
] as const;

type Review = ApplyReviewResult & { cardId: string; rating: Rating };

export function FlashcardStudySession({
  queue,
  cards,
  title,
  onExit,
  exitLabel,
  cardContext,
  doneActions,
}: {
  queue: string[];
  cards: FlashcardRecord[];
  title: string;
  onExit: () => void;
  exitLabel?: string;
  /** Says where the current card comes from, for queues that mix workspaces. */
  cardContext?: (card: FlashcardRecord) => ReactNode;
  /** Shown under the result once no card is left. */
  doneActions?: ReactNode;
}) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const locale = usePrefs((state) => state.locale);
  const [view, setView] = useState(locale);
  const [history, setHistory] = useState<Review[]>([]);
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const [editCard, setEditCard] = useState<FlashcardRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const revealedAt = useRef(0);
  const reviewed = new Set(history.map((review) => review.cardId));
  const byId = new Map(cards.map((card) => [card.id, card]));
  const remaining = queue.filter((id) => !reviewed.has(id) && byId.has(id));
  const card = remaining[0] ? byId.get(remaining[0]) : undefined;
  const revealed = card !== undefined && card.id === revealedId;
  // The marked text has one language; an English side is shown as a plain card.
  const blanks = card?.cloze && !(view === "en" && card.questionEn)
    ? clozeParts(card.cloze.text, card.cloze.index)
    : null;
  const hidden = blanks && card?.cloze
    ? buildClozeCards(card.cloze.text).find((entry) => entry.index === card.cloze!.index)?.answer
    : card?.answer;
  const total = remaining.length + history.length;
  const lastReview = history.at(-1);
  const hasBilingual = queue.some((id) => Boolean(byId.get(id)?.questionEn));
  const needsReview = history.filter((review) => review.rating === "again").length;

  function reveal() {
    if (!card || saving.current) return;
    revealedAt.current = Date.now();
    setRevealedId(card.id);
  }

  async function rate(rating: Rating) {
    if (!card || !revealed || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      const next = computeSm2(card, rating);
      const review = await applyReview(card.id, rating, next, {
        durationMs: Date.now() - revealedAt.current,
        expectedReviewCount: card.reviewCount,
      });
      setHistory((current) => [...current, { ...review, cardId: card.id, rating }]);
      setRevealedId(null);
    } catch (error) {
      toast({ variant: "error", title: pick("Tekrar kaydedilemedi", "Couldn’t save review"), description: String(error) });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function undo() {
    if (!lastReview || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await revertReview(lastReview.cardId, lastReview.logId, lastReview.snapshot);
      setHistory((current) => current.slice(0, -1));
      revealedAt.current = Date.now();
      setRevealedId(lastReview.cardId);
    } catch (error) {
      toast({ variant: "error", title: pick("Geri alınamadı", "Couldn’t undo review"), description: String(error) });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target;
      if (event.defaultPrevented || event.isComposing || event.repeat || busy || editCard) return;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z" && lastReview) {
        event.preventDefault();
        void undo();
        return;
      }
      if (!card || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === " " && !revealed && !(target instanceof HTMLElement && target.closest("a, button"))) {
        event.preventDefault();
        reveal();
      } else if (event.key.toLowerCase() === "e") {
        event.preventDefault();
        setEditCard(card);
      } else if (revealed) {
        const choice = RATINGS.find((rating) => rating.shortcut === event.key);
        if (!choice) return;
        event.preventDefault();
        void rate(choice.value);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <section className="mx-auto w-full max-w-3xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Button size="sm" variant="ghost" className="shadow-none" onClick={onExit} disabled={busy}>
          <ArrowLeft className="size-4" aria-hidden /> {exitLabel ?? pick("Kartlara dön", "Back to cards")}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {hasBilingual ? (
            <SegmentedControl
              size="sm" value={view} onChange={setView}
              options={[{ value: "tr", label: "TR" }, { value: "en", label: "EN" }]}
              ariaLabel={pick("Kart dili", "Card language")}
            />
          ) : null}
          <Button size="sm" variant="ghost" className="shadow-none" disabled={!lastReview || busy} onClick={() => void undo()}>
            <Undo2 className="size-4" aria-hidden /> {pick("Geri al", "Undo")}
          </Button>
        </div>
      </div>

      {card ? (
        <>
          <div className="mb-5">
            <div className="mb-2 flex items-end justify-between gap-3">
              <h1 className="font-serif text-2xl tracking-tight text-ink">{title}</h1>
              <span className="shrink-0 text-sm text-ink-3 tabular-nums">{history.length + 1} / {total}</span>
            </div>
            <progress className="study-progress" max={total} value={history.length} aria-label={pick("Tekrar ilerlemesi", "Review progress")} />
          </div>
          <div className="overflow-hidden rounded-3xl border border-rule bg-paper-2 shadow-[var(--shadow-soft)]">
            {cardContext ? <div className="border-b border-rule-soft px-5 py-2.5 sm:px-7">{cardContext(card)}</div> : null}
            <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3 sm:px-7">
              <span className="flex items-center gap-2 text-sm font-semibold text-ink-3">
                <Layers className="size-4 text-accent" aria-hidden />
                {card.reviewCount === 0 ? pick("Yeni kart", "New card") : pick("Tekrar kartı", "Review card")}
                {isLeech(card) ? <LeechBadge /> : null}
              </span>
              <Button size="icon-sm" variant="ghost" className="shadow-none" onClick={() => setEditCard(card)} disabled={busy} aria-label={pick("Kartı düzenle", "Edit card")}>
                <Pencil className="size-4" aria-hidden />
              </Button>
            </div>
            <div className="px-5 py-7 sm:px-8 sm:py-9">
              <div role="heading" aria-level={2} className="m-0 text-pretty font-serif text-[clamp(1.5rem,4vw,2.15rem)] leading-tight break-words text-ink">
                {blanks && card.cloze ? (
                  <CardText className="text-ink" text={card.cloze.text} cloze={{ index: card.cloze.index, revealed }} />
                ) : (
                  <CardText className="text-ink" text={view === "en" ? card.questionEn ?? card.question : card.question} />
                )}
              </div>
              {card.cloze ? (
                <p role="status" className="sr-only">{revealed ? `${pick("Cevap", "Answer")}: ${hidden}` : ""}</p>
              ) : null}
              {revealed && blanks && card.cloze?.extra ? (
                <CardText className="mt-6 border-t border-accent-soft pt-5 text-base leading-7 break-words" text={card.cloze.extra} />
              ) : null}
              {revealed && blanks ? (
                card.notePassages?.map((passage) => (
                  <PassageLink key={`${passage.id}:${passage.line}`} workspaceId={card.workspaceId} passage={passage} className="mt-3" />
                ))
              ) : revealed ? (
                <div className="mt-6 border-t border-accent-soft pt-5">
                  <p className="mb-2 text-sm font-semibold text-accent-ink">{pick("Cevap", "Answer")}</p>
                  <CardText className="text-base leading-7 break-words" text={view === "en" ? card.answerEn ?? card.answer : card.answer} />
                  {card.notePassages?.map((passage) => (
                    <PassageLink key={`${passage.id}:${passage.line}`} workspaceId={card.workspaceId} passage={passage} className="mt-3" />
                  ))}
                </div>
              ) : (
                <p className="mt-4 text-sm text-ink-3">{pick("Cevabı açmadan önce hatırlamaya çalış.", "Try to recall the answer before revealing it.")}</p>
              )}
              {revealed ? (
                <SourcePassage
                  key={card.id}
                  sourceId={card.sourceId ?? card.citations?.[0]?.sourceId}
                  chunkRef={card.chunkId}
                  section={card.citations?.[0]?.section}
                  madeAt={card.createdAt}
                  ask={{ label: pick("Öğretmene sor", "Ask the tutor"), draft: cardQuestion(card, view, pick) }}
                  className="mt-5"
                />
              ) : null}
            </div>
          </div>
          {revealed ? (
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={pick("Hatırlama düzeyi", "Recall rating")}>
              {RATINGS.map((rating) => (
                <button
                  key={rating.value}
                  type="button"
                  disabled={busy}
                  aria-keyshortcuts={rating.shortcut}
                  onClick={() => void rate(rating.value)}
                  className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-rule-strong bg-paper-2 px-3 py-2.5 text-left text-ink hover:border-accent hover:bg-accent-wash focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
                >
                  <span>
                    <span className="block text-sm font-semibold">{pick(rating.tr, rating.en)}</span>
                    <span className="mt-1 block text-xs text-ink-3">{formatNextDue(rating.value, computeSm2(card, rating.value), pick)}</span>
                  </span>
                  <span className="hidden sm:inline"><Kbd>{rating.shortcut}</Kbd></span>
                </button>
              ))}
            </div>
          ) : (
            <Button className="mt-4 w-full border-accent-soft bg-accent-wash text-accent-ink" variant="ghost" onClick={reveal} aria-keyshortcuts="Space">
              {pick("Cevabı göster", "Show answer")} <span className="hidden sm:inline"><Kbd>{pick("Boşluk", "Space")}</Kbd></span>
            </Button>
          )}
        </>
      ) : (
        <div className="rounded-3xl border border-rule bg-paper-2 px-6 py-12 text-center">
          <span className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
            <Check className="size-7" aria-hidden />
          </span>
          <h1 className="font-serif text-4xl tracking-tight text-ink">{pick("Oturum tamamlandı", "Session complete")}</h1>
          <p className="mt-3 text-sm text-ink-3">{pick(`${history.length} kart tekrar edildi.`, `${history.length} cards reviewed.`)}</p>
          {needsReview > 0 ? (
            <p className="mt-3 flex items-center justify-center gap-2 text-sm text-ink-2">
              <RotateCcw className="size-4" aria-hidden />
              {pick(`${needsReview} kart yaklaşık 10 dakika sonra tekrar hazır olacak.`, `${needsReview} cards will be ready again in about 10 minutes.`)}
            </p>
          ) : null}
          {doneActions ? <div className="mt-6 flex flex-wrap justify-center gap-2">{doneActions}</div> : null}
        </div>
      )}
      {editCard ? <FlashcardEditModal open card={editCard} onClose={() => setEditCard(null)} /> : null}
    </section>
  );
}
