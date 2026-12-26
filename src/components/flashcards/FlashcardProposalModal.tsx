"use client";

import { Check, Loader2, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { PassageLink } from "@/components/obsidian/PassageLink";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { ContentLangMode } from "@/lib/ai/content-language";
import type { FlashcardGenCard } from "@/lib/ai/prompts/flashcard-gen";
import { buildClozeCards } from "@/lib/cloze/cloze";
import { clozeCardInputs, saveGeneratedFlashcards, type FlashcardInput } from "@/lib/db/flashcards";
import { estimatedCostText } from "@/lib/ai/cost-text";
import { useDecks } from "@/lib/db/hooks";
import type { NotesOrigin } from "@/lib/folder-study/types";
import type { Passage } from "@/lib/obsidian/types";
import { CardPreview } from "./CardPreview";
import { CLOZE_TEXT_MAX, ClozeEditor } from "./ClozeEditor";

type Provenance = {
  kind: "chat" | "batch" | "notes";
  chunkIds?: string[];
  threadId?: string;
  /** Cards made from a notes folder: which notes went to which provider. */
  notes?: NotesOrigin;
  model: string;
};

/** A generated card; cards made from notes carry the passages they cite. */
export type ProposalCard = FlashcardGenCard & { notePassages?: Passage[] };

export type FlashcardProposalModalProps = {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  /** Optional sourceId to attach to every saved card; falls back to undefined
   *  when proposals span multiple sources (batch over a workspace). */
  sourceId?: string;
  cards: ProposalCard[];
  /** Deck created when no deck is picked; defaults to "AI suggestions". */
  fallbackDeck?: { name: string; nameEn: string };
  /** Content-language mode the batch was generated under. `"both"` means each
   *  card carries parallel `questionEn`/`answerEn` and the deck/cards land as
   *  bilingual so the cards view offers the local TR/EN toggle. */
  langMode?: ContentLangMode;
  estimatedCostUsd: number;
  /** Provider that was paid; decides whether an unpriced run may be called free. */
  presetId?: string;
  provenance: Provenance;
  /** Hook for callers that want to know how many cards landed (e.g. to clear
   *  state in the parent flow). */
  onSaved?: (count: number) => void;
};

type Editable = ProposalCard & { id: string; selected: boolean };

/** How many flashcards one proposal turns into. */
function cardCount(card: ProposalCard): number {
  return card.cloze === undefined ? 1 : buildClozeCards(card.cloze).length;
}

function isComplete(card: ProposalCard): boolean {
  if (card.cloze === undefined) return Boolean(card.question.trim() && card.answer.trim());
  return card.cloze.trim().length <= CLOZE_TEXT_MAX && cardCount(card) > 0;
}

const DEFAULT_DECK_NAME_TR = "AI önerileri";
const DEFAULT_DECK_NAME_EN = "AI suggestions";
const DEFAULT_DECK_COLOR = "var(--color-accent)";
const DEFAULT_DECK = { name: DEFAULT_DECK_NAME_TR, nameEn: DEFAULT_DECK_NAME_EN };

export function FlashcardProposalModal({
  open,
  onClose,
  workspaceId,
  sourceId,
  cards,
  fallbackDeck = DEFAULT_DECK,
  langMode,
  estimatedCostUsd,
  presetId,
  provenance,
  onSaved,
}: FlashcardProposalModalProps) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const decks = useDecks(workspaceId);
  const targetId = useId();
  const [editable, setEditable] = useState<Editable[]>([]);
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Reset draft state every time the modal opens with a new proposal set.
  useEffect(() => {
    if (!open) return;
    const nextEditable = cards.map((c, i) => ({
      ...c,
      id: `proposal-${i}`,
      selected: true,
    }));
    queueMicrotask(() => {
      setEditable(nextEditable);
      setTarget("");
      setConfirmDiscard(false);
    });
  }, [open, cards]);

  const selectedCards = editable.filter((card) => card.selected && isComplete(card));
  const selectedCount = selectedCards.reduce((sum, card) => sum + cardCount(card), 0);
  const selectedItems = selectedCards.length;
  const generatedCount = cards.reduce((sum, card) => sum + cardCount(card), 0);

  const updateCard = (id: string, patch: Partial<Editable>): void => {
    setEditable((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const removeCard = (id: string): void => {
    setEditable((prev) => prev.filter((e) => e.id !== id));
  };

  async function handleSave(): Promise<void> {
    if (selectedCount === 0 || saving) return;
    setSaving(true);
    try {
      const isBilingual = langMode === "both";
      const generatedAt = Date.now();
      const payload = selectedCards.flatMap((card): Omit<FlashcardInput, "workspaceId" | "deckId">[] => {
        const questionEn = card.questionEn?.trim();
        const answerEn = card.answerEn?.trim();
        const shared = {
          ...(sourceId ? { sourceId } : {}),
          ...(card.sourceChunkId ? { chunkId: card.sourceChunkId } : {}),
          ...(langMode ? { langMode } : {}),
          tags: card.tags ?? [],
          ...(card.sourceSection
            ? { citations: [{ section: card.sourceSection }] }
            : {}),
          ...(card.notePassages?.length ? { notePassages: card.notePassages } : {}),
          generatedFrom: {
            kind: provenance.kind,
            ...(provenance.chunkIds ? { chunkIds: provenance.chunkIds } : {}),
            ...(provenance.threadId ? { threadId: provenance.threadId } : {}),
            ...(provenance.notes ? { notes: provenance.notes } : {}),
            model: provenance.model,
            generatedAt,
          },
        };
        if (card.cloze !== undefined) {
          return clozeCardInputs({ ...shared, workspaceId, text: card.cloze.trim() });
        }
        return [{
          ...shared,
          question: card.question.trim(),
          answer: card.answer.trim(),
          ...(isBilingual && questionEn ? { questionEn } : {}),
          ...(isBilingual && answerEn ? { answerEn } : {}),
        }];
      });
      const saved = await saveGeneratedFlashcards({
        workspaceId,
        name: fallbackDeck.name,
        nameEn: fallbackDeck.nameEn,
        color: DEFAULT_DECK_COLOR,
        ...(langMode ? { langMode } : {}),
      }, target || undefined, payload);
      toast({
        variant: "success",
        title: pick(
          `${saved} kart kaydedildi`,
          `${saved} card${saved === 1 ? "" : "s"} saved`,
        ),
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast({
        variant: "error",
        title: pick("Kayıt başarısız", "Save failed"),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  }

  // Esc, the backdrop and the X are easy to hit by accident and the cards were
  // paid for; the explicit "Discard" button stays a single click.
  function requestClose(): void {
    if (saving) return;
    if (editable.length > 0) setConfirmDiscard(true);
    else onClose();
  }

  const costLabel = estimatedCostText(estimatedCostUsd, presetId, pick);

  return (
    <Modal
      open={open}
      onClose={requestClose}
      closeOnEsc={!saving}
      closeOnBackdrop={!saving}
      size="full"
      title={
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-accent" aria-hidden />
          {pick("Önerilen kartlar", "Proposed cards")}
        </div>
      }
      description={pick(
        `${generatedCount} kart üretildi · seçileni desteye ekle (${costLabel}).`,
        `${generatedCount} cards generated · pick what to keep (${costLabel}).`,
      )}
      footer={confirmDiscard ? (
        <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink">{pick(`Kaydedilmemiş ${editable.length} kart silinsin mi?`, `Discard ${editable.length} unsaved card${editable.length === 1 ? "" : "s"}?`)}</span>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setConfirmDiscard(false)}>{pick("Düzenlemeye dön", "Keep editing")}</Button>
            <Button size="sm" variant="danger" onClick={onClose}>{pick("Kartları sil", "Discard cards")}</Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[11px] text-ink-3">
            {pick(
              `${selectedItems} / ${editable.length} seçili`,
              `${selectedItems} / ${editable.length} selected`,
            )}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={onClose} disabled={saving}>
              {pick("Vazgeç", "Discard")}
            </Button>
            <Button
              size="sm"
              variant="accent"
              onClick={() => void handleSave()}
              disabled={selectedCount === 0 || saving}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden />
              )}
              {pick(`Seçili ${selectedCount} kartı kaydet`, `Save ${selectedCount} card${selectedCount === 1 ? "" : "s"}`)}
            </Button>
          </div>
        </div>
      )}
    >
      {editable.length > 0 ? (
        <div className="mb-4 rounded-xl border border-rule bg-paper-2 p-3">
          <label htmlFor={targetId} className="mb-2 block text-sm font-semibold text-ink">{pick("Hedef deste", "Destination deck")}</label>
          <select id={targetId} value={target} onChange={(event) => setTarget(event.target.value)} disabled={saving}
            className="min-h-10 w-full rounded-lg border border-rule-strong bg-paper px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <option value="">{pick(fallbackDeck.name, fallbackDeck.nameEn)}</option>
            {decks?.filter((deck) => deck.name !== fallbackDeck.name || deck.nameEn !== fallbackDeck.nameEn).map((deck) => (
              <option key={deck.id} value={deck.id}>{pick(deck.name, deck.nameEn ?? deck.name)}</option>
            ))}
          </select>
        </div>
      ) : null}
      {editable.length === 0 ? (
        <div className="grid place-items-center py-12 text-center text-[13px] text-ink-3">
          {pick("Hiç kart üretilmedi.", "No cards generated.")}
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {editable.map((card) => (
            <li
              key={card.id}
              className="rounded-[var(--radius-md)] border border-rule bg-paper-2 p-3"
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={card.selected}
                  onChange={(e) => updateCard(card.id, { selected: e.target.checked })}
                  aria-label={pick("Bu kartı kaydet", "Save this card")}
                  className="mt-1 h-4 w-4 cursor-pointer accent-accent"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  {card.cloze !== undefined ? (
                    <ClozeEditor value={card.cloze} onChange={(cloze) => updateCard(card.id, { cloze })} disabled={saving} />
                  ) : (
                    <>
                      <textarea
                        value={card.question}
                        onChange={(e) => updateCard(card.id, { question: e.target.value })}
                        rows={2}
                        placeholder={pick("Soru…", "Question…")}
                        className="w-full resize-y rounded-md border border-rule bg-paper px-2 py-1.5 font-serif text-[14px] text-ink focus:border-ink-5 focus:outline-none"
                      />
                      <textarea
                        value={card.answer}
                        onChange={(e) => updateCard(card.id, { answer: e.target.value })}
                        rows={3}
                        placeholder={pick("Cevap…", "Answer…")}
                        className="w-full resize-y rounded-md border border-rule bg-paper px-2 py-1.5 text-[13.5px] leading-[1.55] text-ink-2 focus:border-ink-5 focus:outline-none"
                      />
                      <CardPreview question={card.question} answer={card.answer} />
                    </>
                  )}
                  {card.notePassages?.map((passage) => (
                    <PassageLink key={`${passage.id}:${passage.line}`} workspaceId={workspaceId} passage={passage} showQuote />
                  ))}
                  {provenance.kind === "notes" && !card.notePassages?.length ? (
                    <p className="text-xs text-ink-3">
                      <span className="rounded border border-rule bg-paper px-1.5 py-0.5 font-mono text-[10.5px] text-ink-3">
                        {pick("Not bağlantısı yok", "No note link")}
                      </span>{" "}
                      {pick(
                        "Model bu kart için gönderilen bir bölümü göstermedi; kaydetmeden önce kontrol et.",
                        "The model did not point to a sent passage for this card; check it before saving.",
                      )}
                    </p>
                  ) : null}
                  {card.sourceSection || (card.tags && card.tags.length > 0) ? (
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-ink-4">
                      {card.sourceSection ? (
                        <span className="rounded border border-rule bg-paper px-1.5 py-0.5 text-accent-ink">
                          {card.sourceSection}
                        </span>
                      ) : null}
                      {card.tags?.map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-rule bg-paper px-1.5 py-0.5"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => removeCard(card.id)}
                  aria-label={pick("Kartı listeden çıkar", "Remove from list")}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded text-ink-3 transition-colors hover:bg-paper-3 hover:text-err"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
