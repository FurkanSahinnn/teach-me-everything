"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteModal } from "@/components/ui/ConfirmDeleteModal";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { buildClozeCards } from "@/lib/cloze/cloze";
import {
  createClozeCards,
  createFlashcard,
  deleteFlashcard,
  listClozeGroup,
  updateClozeGroup,
  updateFlashcard,
} from "@/lib/db/flashcards";
import type { DeckRecord, FlashcardRecord } from "@/lib/db/types";
import { cn } from "@/lib/utils/cn";
import { CardPreview } from "./CardPreview";
import { CLOZE_TEXT_MAX, ClozeEditor } from "./ClozeEditor";

const QUESTION_MAX = 1000;
const ANSWER_MAX = 4000;

type FlashcardEditModalProps = {
  open: boolean;
  onClose: () => void;
  card: FlashcardRecord | null;
  /** New card. An empty `deckId` means no deck. */
  createIn?: { workspaceId: string; deckId: string; sourceId?: string; answer?: string };
  decks?: DeckRecord[];
  onSaved?: () => void;
};

export function FlashcardEditModal({
  open,
  onClose,
  card,
  createIn,
  decks,
  onSaved,
}: FlashcardEditModalProps) {
  const t = useTranslations("flashcard_edit");
  const pick = useLocalePick();
  const { toast } = useToast();
  const questionId = useId();
  const answerId = useId();
  const tagsId = useId();
  const deckIdLabel = useId();
  const initialDeck = card?.deckId ?? createIn?.deckId ?? "";
  const initialAnswer = card?.answer ?? createIn?.answer ?? "";

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [questionEn, setQuestionEn] = useState("");
  const [answerEn, setAnswerEn] = useState("");
  // Only cards that already carry an English side get the second pair.
  const bilingual = Boolean(card?.questionEn || card?.answerEn);
  const [tagsRaw, setTagsRaw] = useState("");
  const [deckId, setDeckId] = useState(initialDeck);
  const [submitting, setSubmitting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [kind, setKind] = useState<"qa" | "cloze">("qa");
  const [clozeText, setClozeText] = useState("");
  const [extra, setExtra] = useState("");
  const extraId = useId();
  // The type of an existing card is fixed: its history belongs to that question.
  const isCloze = card ? Boolean(card.cloze) : kind === "cloze";
  const siblings = useLiveQuery(
    async () => (card?.cloze ? listClozeGroup(card.workspaceId, card.cloze.groupId) : []),
    [card?.id],
  );

  useEffect(() => {
    if (!open) return;
    const nextQuestion = card?.question ?? "";
    const nextTags = (card?.tags ?? []).join(", ");
    queueMicrotask(() => {
      setQuestion(nextQuestion);
      setAnswer(initialAnswer);
      setQuestionEn(card?.questionEn ?? "");
      setAnswerEn(card?.answerEn ?? "");
      setTagsRaw(nextTags);
      setDeckId(initialDeck);
      setSubmitting(false);
      setKind("qa");
      setClozeText(card?.cloze?.text ?? initialAnswer);
      setExtra(card?.cloze?.extra ?? "");
    });
  }, [open, card, initialDeck, initialAnswer]);

  const trimmedQuestion = question.trim();
  const trimmedAnswer = answer.trim();
  const tags = useMemo(
    () =>
      tagsRaw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    [tagsRaw],
  );
  const existingIndexes = card?.cloze ? siblings?.map((item) => item.cloze!.index) : undefined;
  const wantedIndexes = isCloze ? buildClozeCards(clozeText).map((item) => item.index) : [];
  // An unfinished sentence is not a request to delete anything.
  const removedIndexes = wantedIndexes.length > 0
    ? (existingIndexes ?? []).filter((index) => !wantedIndexes.includes(index))
    : [];
  const clozeValid =
    wantedIndexes.length > 0 &&
    clozeText.trim().length <= CLOZE_TEXT_MAX &&
    extra.trim().length <= ANSWER_MAX &&
    (!card || existingIndexes !== undefined);
  const qaValid =
    trimmedQuestion.length > 0 &&
    trimmedAnswer.length > 0 &&
    trimmedQuestion.length <= QUESTION_MAX &&
    trimmedAnswer.length <= ANSWER_MAX &&
    questionEn.trim().length <= QUESTION_MAX &&
    answerEn.trim().length <= ANSWER_MAX;
  const valid = isCloze ? clozeValid : qaValid;
  const removedCount = removedIndexes.length;

  async function handleSave(): Promise<void> {
    if ((!card && !createIn) || !valid || submitting) return;
    setSubmitting(true);
    try {
      const fields = {
        question: trimmedQuestion,
        answer: trimmedAnswer,
        tags,
      };
      if (isCloze && card?.cloze) {
        await updateClozeGroup({
          workspaceId: card.workspaceId,
          groupId: card.cloze.groupId,
          cardId: card.id,
          text: clozeText.trim(),
          ...(extra !== (card.cloze.extra ?? "") ? { extra } : {}),
          // Only what was changed here goes to the other cards of the sentence.
          patch: {
            ...(tags.join() !== card.tags.join() ? { tags } : {}),
            ...(decks && deckId !== initialDeck ? { deckId: deckId || undefined } : {}),
          },
        });
      } else if (isCloze && createIn) {
        await createClozeCards({
          workspaceId: createIn.workspaceId,
          text: clozeText.trim(),
          extra,
          tags,
          ...(deckId ? { deckId } : {}),
          ...(createIn.sourceId ? { sourceId: createIn.sourceId } : {}),
        });
      } else if (card) {
        await updateFlashcard(card.id, {
          ...fields,
          // An emptied English field removes it, so no stale translation stays.
          ...(bilingual ? { questionEn: questionEn.trim() || undefined, answerEn: answerEn.trim() || undefined } : {}),
          ...(decks ? { deckId: deckId || undefined } : {}),
        });
      } else if (createIn) {
        await createFlashcard({
          ...fields,
          workspaceId: createIn.workspaceId,
          ...(deckId ? { deckId } : {}),
          ...(createIn.sourceId ? { sourceId: createIn.sourceId } : {}),
        });
      }
      toast({
        variant: "success",
        title: t("toast_saved"),
      });
      onSaved?.();
      onClose();
    } catch (err) {
      toast({
        variant: "error",
        title: pick("Kaydedilemedi", "Save failed"),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!card) return;
    try {
      await deleteFlashcard(card.id);
      toast({
        variant: "success",
        title: t("toast_deleted"),
      });
      setDeleteOpen(false);
      onClose();
    } catch (err) {
      toast({
        variant: "error",
        title: pick("Silinemedi", "Delete failed"),
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return (
    <>
      <Modal
        open={open && !deleteOpen}
        onClose={submitting ? () => {} : onClose}
        title={card ? t("title") : pick("Kart oluştur", "Create card")}
        size="lg"
        closeOnBackdrop={!submitting}
        closeOnEsc={!submitting}
        footer={
          <>
            {card ? (
              <Button variant="danger" onClick={() => setDeleteOpen(true)} disabled={submitting}>
                {t("delete")}
              </Button>
            ) : null}
            <div className="flex-1" />
            <Button
              variant="default"
              onClick={onClose}
              disabled={submitting}
            >
              {pick("Vazgeç", "Cancel")}
            </Button>
            <Button
              variant={removedCount > 0 ? "danger" : "primary"}
              onClick={handleSave}
              disabled={!valid || submitting}
              loading={submitting}
            >
              {removedCount > 0
                ? pick(`Kaydet ve ${removedCount} kartı sil`, `Save and delete ${removedCount} card${removedCount === 1 ? "" : "s"}`)
                : t("save")}
            </Button>
          </>
        }
      >
        {card || createIn ? (
          <div className="space-y-4">
            {decks && decks.length > 0 ? (
              <div>
                <label htmlFor={deckIdLabel} className="mb-1.5 block text-sm font-medium text-ink-2">{pick("Deste", "Deck")}</label>
                <select
                  id={deckIdLabel}
                  className="min-h-10 w-full rounded-lg border border-rule bg-paper px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
                  value={deckId}
                  onChange={(event) => setDeckId(event.target.value)}
                >
                  <option value="">{pick("Destesiz", "No deck")}</option>
                  {decks.map((deck) => <option key={deck.id} value={deck.id}>{pick(deck.name, deck.nameEn ?? deck.name)}</option>)}
                </select>
              </div>
            ) : null}
            {!card ? (
              <SegmentedControl
                value={kind}
                onChange={setKind}
                disabled={submitting}
                ariaLabel={pick("Kart türü", "Card type")}
                options={[
                  { value: "qa", label: pick("Soru–cevap", "Question–answer") },
                  { value: "cloze", label: pick("Boşluk doldurma", "Fill in the blank") },
                ]}
              />
            ) : null}

            {isCloze ? (
              <>
                <ClozeEditor
                  value={clozeText}
                  onChange={setClozeText}
                  disabled={submitting}
                  autoFocus
                  {...(card?.cloze && siblings ? { saved: siblings.map((item) => ({
                    index: item.cloze!.index,
                    // The stored answer may carry the extra note; compare the hidden words only.
                    answer: buildClozeCards(item.cloze!.text).find((entry) => entry.index === item.cloze!.index)?.answer ?? item.answer,
                  })) } : {})}
                />
                <div>
                  <label htmlFor={extraId} className="mb-1.5 block text-[12.5px] font-medium text-ink-2">
                    {pick("Ek açıklama (isteğe bağlı)", "Extra note (optional)")}
                  </label>
                  <textarea
                    id={extraId}
                    value={extra}
                    onChange={(e) => setExtra(e.target.value)}
                    rows={2}
                    maxLength={ANSWER_MAX}
                    disabled={submitting}
                    className="w-full resize-y rounded-[10px] border border-rule bg-paper px-3 py-2 text-[14px] text-ink hover:border-rule-strong focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
                  />
                </div>
                <CardPreview question="" answer={extra} />
                {removedCount > 0 ? (
                  <p role="alert" className="rounded-[10px] border border-err bg-paper-2 px-3 py-2 text-[12.5px] text-ink">
                    {pick(
                      `Kaydedince ${removedCount} kart (${removedIndexes.map((index) => `c${index}`).join(", ")}) tekrar geçmişiyle birlikte silinecek.`,
                      `${removedCount} card${removedCount === 1 ? "" : "s"} (${removedIndexes.map((index) => `c${index}`).join(", ")}) will be deleted on save, with the review history.`,
                    )}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <div>
                  <label
                    htmlFor={questionId}
                    className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
                  >
                    {t("question_label")}
                  </label>
                  <textarea
                    id={questionId}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    rows={3}
                    maxLength={QUESTION_MAX + 200}
                    autoFocus
                    className={cn(
                      "w-full resize-y rounded-[10px] border bg-paper px-3 py-2 text-[14px] text-ink",
                      "placeholder:text-ink-4",
                      "transition-[border-color,box-shadow] duration-[120ms] ease-[cubic-bezier(0.2,0.6,0.2,1)]",
                      "focus:outline-none focus-visible:ring-2",
                      trimmedQuestion.length > QUESTION_MAX
                        ? "border-err focus-visible:border-err focus-visible:ring-err/30"
                        : "border-rule hover:border-rule-strong focus-visible:border-accent focus-visible:ring-accent/25",
                    )}
                  />
                  <div className="mt-1 flex justify-end text-[11px] text-ink-4">
                    <span
                      className={cn(
                        trimmedQuestion.length > QUESTION_MAX && "text-err",
                      )}
                    >
                      {trimmedQuestion.length} / {QUESTION_MAX}
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={answerId}
                    className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
                  >
                    {t("answer_label")}
                  </label>
                  <textarea
                    id={answerId}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    rows={6}
                    maxLength={ANSWER_MAX + 500}
                    className={cn(
                      "w-full resize-y rounded-[10px] border bg-paper px-3 py-2 text-[14px] text-ink",
                      "placeholder:text-ink-4",
                      "transition-[border-color,box-shadow] duration-[120ms] ease-[cubic-bezier(0.2,0.6,0.2,1)]",
                      "focus:outline-none focus-visible:ring-2",
                      trimmedAnswer.length > ANSWER_MAX
                        ? "border-err focus-visible:border-err focus-visible:ring-err/30"
                        : "border-rule hover:border-rule-strong focus-visible:border-accent focus-visible:ring-accent/25",
                    )}
                  />
                  <div className="mt-1 flex justify-end text-[11px] text-ink-4">
                    <span
                      className={cn(
                        trimmedAnswer.length > ANSWER_MAX && "text-err",
                      )}
                    >
                      {trimmedAnswer.length} / {ANSWER_MAX}
                    </span>
                  </div>
                </div>

                <CardPreview question={question} answer={answer} />

                {bilingual ? (
                  <>
                    {([
                      { key: "q", label: pick("Soru (İngilizce)", "Question (English)"), value: questionEn, set: setQuestionEn, max: QUESTION_MAX, rows: 3 },
                      { key: "a", label: pick("Cevap (İngilizce)", "Answer (English)"), value: answerEn, set: setAnswerEn, max: ANSWER_MAX, rows: 6 },
                    ]).map((field) => (
                      <label key={field.key} className="block">
                        <span className="mb-1.5 block text-[12.5px] font-medium text-ink-2">{field.label}</span>
                        <textarea
                          value={field.value}
                          onChange={(e) => field.set(e.target.value)}
                          rows={field.rows}
                          maxLength={field.max + 200}
                          className="w-full resize-y rounded-[10px] border border-rule bg-paper px-3 py-2 text-[14px] text-ink hover:border-rule-strong focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
                        />
                        <span className={cn("mt-1 flex justify-end text-[11px] text-ink-4", field.value.trim().length > field.max && "text-err")}>
                          {field.value.trim().length} / {field.max}
                        </span>
                      </label>
                    ))}
                  </>
                ) : null}
              </>
            )}

            <div>
              <label
                htmlFor={tagsId}
                className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
              >
                {t("tags_label")}
              </label>
              <input
                id={tagsId}
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder={t("tags_hint")}
                className={cn(
                  "w-full rounded-[10px] border border-rule bg-paper px-3 py-[9px] text-[14px] text-ink",
                  "placeholder:text-ink-4",
                  "transition-[border-color,box-shadow] duration-[120ms] ease-[cubic-bezier(0.2,0.6,0.2,1)]",
                  "focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25",
                )}
              />
              {tags.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center rounded-md border border-rule bg-paper-2 px-2 py-0.5 text-[11.5px] text-ink-2"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>
      <ConfirmDeleteModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title={t("delete_confirm_title")}
        description={card?.cloze
          ? pick(
              "Yalnızca bu kart silinir; aynı cümledeki diğer kartlar kalır. Cümleyi sonradan kaydedersen bu kart yeniden oluşur; kalıcı olması için boşluğu cümleden kaldır.",
              "Only this card is deleted; the other cards of this sentence stay. Saving the sentence again later recreates it, so remove the blank from the sentence to keep it gone.",
            )
          : t("delete_confirm_desc")}
        confirmText={pick("sil", "delete")}
        confirmInputLabel={pick(
          "Onaylamak için 'sil' yaz.",
          "Type 'delete' to confirm.",
        )}
        confirmButtonLabel={t("delete")}
        cancelButtonLabel={pick("Vazgeç", "Cancel")}
      />
    </>
  );
}
