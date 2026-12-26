"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { FlashcardProposalModal } from "./FlashcardProposalModal";
import {
  estimateCost,
  FlashcardGenError,
  runFlashcardGen,
  type RunFlashcardGenResult,
} from "@/lib/ai/flashcard-gen";
import {
  defaultContentLangMode,
  deriveGenLocale,
  resolveBilingualPair,
  type ContentLangMode,
} from "@/lib/ai/content-language";
import type { FlashcardGenCardType } from "@/lib/ai/prompts/flashcard-gen";
import { estimatedCostText, estimateInputTokens, OUTPUT_TOKENS_PER_ITEM } from "@/lib/ai/cost-text";
import { runTranslate, type TranslateItem } from "@/lib/ai/translate";
import { findChatOption } from "@/lib/ai/model-options";
import { resolveChatCredentialForPreset } from "@/lib/ai/anthropic-credential";
import { listChunksBySource } from "@/lib/db/chunks";
import { useSources } from "@/lib/db/hooks";
import type { SourceRecord } from "@/lib/db/types";
import { highlightMaterial, linkToHighlights, type PlacedHighlight } from "@/lib/highlights/passages";
import { linkToChunks } from "@/lib/study/chunk-ref";
import { truncatedNotice } from "@/components/quiz/truncated-notice";
import { usePrefs } from "@/stores/prefs";

const COUNT_CHOICES = [5, 10, 20] as const;
type CountChoice = (typeof COUNT_CHOICES)[number];

export type GenerateBatchModalProps = {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  /** Optional: when launched from inside a source reader, pre-pick that
   *  source so the user doesn't have to scroll to find it. */
  initialSourceId?: string;
  /** Generation mode. `"batch"` (default) spans the whole source. `"single"`
   *  anchors the prompt to a specific chat exchange via `chatContext` so the
   *  proposed cards focus on what the user just discussed. */
  mode?: "single" | "batch";
  /** Free-text snippet (typically `User: ... \n Assistant: ...`) that's
   *  prepended to the prompt when `mode === "single"`. Ignored otherwise. */
  chatContext?: string;
  /** Thread id propagated to `generatedFrom.threadId` so chat-originated
   *  cards trace back to the conversation that produced them. */
  threadId?: string;
  /** Optional chunk-id allowlist. When set, the gen call sees only these
   *  chunks (4.D weak-spot flow) and provenance.chunkIds is the same set. */
  chunkIds?: string[];
  /** Makes the cards from these highlights of `initialSourceId` only. */
  highlights?: readonly PlacedHighlight[];
};

export function GenerateBatchModal({
  open,
  onClose,
  workspaceId,
  initialSourceId,
  mode = "batch",
  chatContext,
  threadId,
  chunkIds,
  highlights,
}: GenerateBatchModalProps) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const sourceLabelId = useId();
  const operation = useRef<AbortController | null>(null);
  const loadedSources = useSources(workspaceId);
  const sources = useMemo(() => loadedSources ?? [], [loadedSources]);
  const modelId = usePrefs((s) => s.modelBindings.flashcardGen);
  const locale = usePrefs((s) => s.locale);
  const aiResponseLocale = usePrefs((s) => s.aiResponseLocale);

  const [sourceId, setSourceId] = useState<string | undefined>(initialSourceId);
  // Single-mode defaults to fewer cards (3) — the chat context is narrow
  // enough that asking for 10 cards forces the model to hallucinate breadth.
  const [count, setCount] = useState<CountChoice>(mode === "single" || (highlights && highlights.length <= 3) ? 5 : 10);
  // Content-language mode for the batch. Default follows the user's existing
  // output-locale settings (an explicit tr/en AI-response locale wins, else the
  // UI locale). "both" generates in one language + translates into the other.
  const [langMode, setLangMode] = useState<ContentLangMode>(() =>
    defaultContentLangMode(aiResponseLocale, locale),
  );
  const [cardType, setCardType] = useState<FlashcardGenCardType>("qa");
  // A marked sentence cannot be translated safely, so blanks come in one language.
  const effectiveLang: ContentLangMode = cardType !== "qa" && langMode === "both" ? locale : langMode;
  const [running, setRunning] = useState(false);
  const [proposal, setProposal] = useState<{ result: RunFlashcardGenResult; sourceId: string; langMode: ContentLangMode } | null>(null);
  useEffect(() => () => operation.current?.abort(), []);

  // Re-seed the language mode from current prefs each time the modal opens so a
  // settings change between sessions is reflected.
  useEffect(() => {
    if (!open) return;
    const next = defaultContentLangMode(aiResponseLocale, locale);
    queueMicrotask(() => setLangMode(next));
  }, [open, aiResponseLocale, locale]);

  const chatOption = useMemo(() => findChatOption(modelId), [modelId]);
  const lockedSourceId = chunkIds?.length || highlights ? initialSourceId : undefined;
  const readySources = sources.filter((source) => source.ingestStatus === "ready");
  const selectedSource = readySources.find((source) => source.id === (lockedSourceId ?? sourceId))
    ?? (lockedSourceId ? undefined : readySources[0]);
  const selectedSourceId = selectedSource?.id;

  const [estimateTokens, setEstimateTokens] = useState(0);
  // Recompute token estimate when source, chunk allowlist, or count changes.
  // Loaded once per selection — chunks are read straight from Dexie because
  // the upper bound (50 chunks @ ~1k tokens) keeps the call cheap.
  useEffect(() => {
    if (!selectedSourceId) {
      queueMicrotask(() => setEstimateTokens(0));
      return;
    }
    if (highlights) {
      queueMicrotask(() => setEstimateTokens(estimateInputTokens(highlightMaterial(highlights))));
      return;
    }
    let cancelled = false;
    void (async () => {
      const all = await listChunksBySource(selectedSourceId);
      if (cancelled) return;
      const allow = chunkIds && chunkIds.length > 0 ? new Set(chunkIds) : null;
      const filtered = allow
        ? all.filter((c) => allow.has(c.id) || allow.has(`#${c.index}`))
        : all;
      setEstimateTokens(estimateInputTokens(filtered));
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedSourceId, chunkIds, highlights]);

  const estimatedCost = useMemo(() => {
    return estimateCost(chatOption?.modelId ?? modelId, {
      input_tokens: estimateTokens,
      output_tokens: count * OUTPUT_TOKENS_PER_ITEM,
    });
  }, [chatOption?.modelId, modelId, estimateTokens, count]);

  const canRun = !running && Boolean(selectedSource) && Boolean(chatOption);

  async function handleRun(): Promise<void> {
    if (!canRun || !selectedSource || !chatOption || operation.current) return;
    const task = new AbortController();
    operation.current = task;
    setRunning(true);
    try {
      const all = highlights ? [] : await listChunksBySource(selectedSource.id);
      const allow =
        chunkIds && chunkIds.length > 0 ? new Set(chunkIds) : null;
      const chunks = allow
        ? all.filter((c) => allow.has(c.id) || allow.has(`#${c.index}`))
        : all;
      const material = highlights ? highlightMaterial(highlights) : chunks;
      if (material.length === 0) {
        throw new Error(
          allow
            ? pick(
                "Seçilen bölümler bu kaynakta bulunamadı.",
                "Selected sections not found in this source.",
              )
            : pick("Bu kaynaktan metin çıkarılamadı.", "No text could be taken from this source."),
        );
      }
      const cred = await resolveChatCredentialForPreset(chatOption.presetId);
      if (!cred) {
        throw new Error(
          pick(
            `${chatOption.label} için anahtar yok.`,
            `No API key stored for ${chatOption.label}.`,
          ),
        );
      }
      const { apiKey, authKind } = cred;
      const { primary, keepEnglishTerms, translateTo } = deriveGenLocale(
        effectiveLang,
        locale,
      );
      // One canonical generation produces the cards in `primary`.
      const result = await runFlashcardGen({
        signal: task.signal,
        modelId,
        apiKey,
        ...(authKind ? { authKind } : {}),
        source: selectedSource,
        chunks: material,
        ...(highlights ? { fromHighlights: true, requireCitations: true } : {}),
        locale: primary,
        keepEnglishTerms,
        count,
        mode,
        ...(cardType !== "qa" ? { cardType } : {}),
        ...(mode === "single" && chatContext ? { chatContext } : {}),
      });

      // "both": translate the generated cards into the other language with a
      // parallel batched pass, then fold the result back into parallel `*En`
      // fields. The base question/answer always hold Turkish, `*En` English.
      if (translateTo) {
        const items: TranslateItem[] = result.cards.map((c, i) => ({
          id: String(i),
          fields: { question: c.question, answer: c.answer },
        }));
        const translated = await runTranslate({
          signal: task.signal,
          target: translateTo,
          items,
          modelId,
          apiKey,
          ...(authKind ? { authKind } : {}),
          domainHint: pick("bir flashcard destesi", "a flashcard deck"),
        });
        result.cards = result.cards.map((c, i) => {
          const tr = translated.byId.get(String(i));
          const q = resolveBilingualPair(
            primary,
            translateTo,
            c.question,
            tr?.question,
          );
          const a = resolveBilingualPair(
            primary,
            translateTo,
            c.answer,
            tr?.answer,
          );
          return {
            ...c,
            question: q.base,
            answer: a.base,
            ...(q.en !== undefined ? { questionEn: q.en } : {}),
            ...(a.en !== undefined ? { answerEn: a.en } : {}),
          };
        });
        if (translated.partial) {
          toast({
            variant: "info",
            title: pick("Çeviri kısmen tamamlandı", "Translation partial"),
            description: pick(
              "Bazı kartlar için çeviri alınamadı; kaynak dil korundu.",
              "Some cards couldn't be translated; source text was kept.",
            ),
          });
        }
      }

      task.signal.throwIfAborted();
      if (result.truncated) {
        toast(truncatedNotice(pick, result.cards.length, mode === "single" ? 1 : count));
      }
      if (result.dropped) {
        toast({
          variant: "info",
          title: pick(
            `${result.dropped} geçersiz öğe çıkarıldı`,
            `${result.dropped} invalid item${result.dropped === 1 ? " was" : "s were"} left out`,
          ),
          description: pick(
            "Model bunlarda boşlukları yanlış yazdı.",
            "The model wrote their blanks wrongly.",
          ),
        });
      }
      result.cards = highlights ? linkToHighlights(result.cards, highlights) : linkToChunks(result.cards, chunks);
      setProposal({ result, sourceId: selectedSource.id, langMode: effectiveLang });
    } catch (err) {
      if (task.signal.aborted) return;
      const message =
        err instanceof FlashcardGenError && err.code === "invalid_cards"
          ? pick(
              "Modelin yazdığı cümlelerin hiçbiri kullanılamadı. Tekrar dene ya da başka bir model seç.",
              "None of the sentences the model wrote could be used. Try again or pick another model.",
            )
          : err instanceof FlashcardGenError && err.code !== "truncated"
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err);
      toast({
        variant: "error",
        title: pick("Üretim başarısız", "Generation failed"),
        description: message,
      });
    } finally {
      operation.current = null;
      setRunning(false);
    }
  }

  const proposalChunkIds = useMemo(() => {
    const ids = highlights ? [...new Set(highlights.flatMap(({ chunk }) => chunk?.id ?? []))] : chunkIds;
    return ids && ids.length > 0 ? ids : undefined;
  }, [chunkIds, highlights]);

  return (
    <>
      <Modal
        open={open && !proposal}
        onClose={running ? () => operation.current?.abort() : onClose}
        size="lg"
        title={
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent" aria-hidden />
            {highlights
              ? pick("Vurgulardan kart üret", "Generate cards from highlights")
              : mode === "single"
              ? pick("Sohbetten kart üret", "Generate cards from this exchange")
              : pick("AI'dan kart üret", "Generate cards with AI")}
          </div>
        }
        description={
          highlights
            ? pick(
                `Kartlar seçtiğin ${highlights.length} vurgudan üretilir; önerileri tek tek onaylarsın.`,
                `Cards are made from the ${highlights.length} highlight${highlights.length === 1 ? "" : "s"} you picked; you approve each proposal.`,
              )
            : mode === "single"
            ? pick(
                "Az önceki yanıta odaklı kartlar üretilecek; modeli yine sen seçtin.",
                "Cards will focus on the recent exchange; the model is your default.",
              )
            : pick(
                "Bir kaynak seç, kaç kart istediğini söyle ve önerileri tek tek onayla.",
                "Pick a source, choose how many cards you want, then approve each proposal.",
              )
        }
        footer={
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[11px] text-ink-3">
              {`${pick("Tahmini maliyet", "Estimated cost")}: ${estimatedCostText(estimatedCost, chatOption?.presetId, pick)}`}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={running ? () => operation.current?.abort() : onClose}>
                {pick("İptal", "Cancel")}
              </Button>
              <Button
                size="sm"
                variant="accent"
                onClick={() => void handleRun()}
                disabled={!canRun}
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                )}
                {running
                  ? pick("Üretiliyor…", "Generating…")
                  : pick(`${count} kart üret`, `Generate ${count} cards`)}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {mode === "single" && chatContext ? (
            <div className="rounded border border-rule bg-paper-2 p-3 text-[12px] leading-[1.55] text-ink-2">
              <div className="mb-1 font-mono text-[10.5px] uppercase tracking-[0.06em] text-ink-3">
                {pick("Sohbet bağlamı", "Chat context")}
              </div>
              <p className="line-clamp-4 whitespace-pre-wrap">{chatContext}</p>
            </div>
          ) : null}
          {sources.length === 0 ? (
            <div className="rounded border border-dashed border-rule bg-paper-2 p-4 text-center text-[13px] text-ink-3">
              {pick(
                "Önce bu çalışma alanına bir kaynak yükle.",
                "Add a source to this workspace first.",
              )}
            </div>
          ) : (
            <div>
              <label htmlFor={sourceLabelId} className="mb-2 block text-sm font-semibold text-ink">
                {pick("Kaynak", "Source")}
              </label>
              <select
                id={sourceLabelId}
                value={selectedSourceId ?? ""}
                disabled={running || Boolean(lockedSourceId) || !readySources.length}
                onChange={(e) => setSourceId(e.target.value || undefined)}
                className="w-full rounded-md border border-rule bg-paper px-3 py-2 text-[13.5px] text-ink focus:border-ink-5 focus:outline-none"
              >
                {sources.map((s: SourceRecord) => (
                  <option key={s.id} value={s.id} disabled={s.ingestStatus !== "ready"}>
                    {pick(s.title, s.titleEn ?? s.title)}
                    {s.ingestStatus !== "ready" ? ` · ${s.ingestStatus}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3">
              {pick("Kart türü", "Card type")}
            </div>
            <SegmentedControl<FlashcardGenCardType>
              value={cardType}
              disabled={running}
              ariaLabel={pick("Kart türü", "Card type")}
              onChange={setCardType}
              options={[
                { value: "qa", label: pick("Soru–cevap", "Question–answer") },
                { value: "cloze", label: pick("Boşluk doldurma", "Fill in the blank") },
                { value: "mixed", label: pick("Karışık", "Mixed") },
              ]}
            />
            {cardType !== "qa" ? (
              <p className="mt-1.5 text-[11.5px] text-ink-4">
                {pick(
                  "Birden fazla boşluğu olan bir cümle birden fazla kart olur; toplam kart sayısı seçtiğinden fazla olabilir.",
                  "A sentence with several blanks makes several cards, so you may get more cards than the number you pick.",
                )}
              </p>
            ) : null}
          </div>

          <div>
            <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3">
              {pick("Kart sayısı", "Card count")}
            </div>
            <SegmentedControl
              value={String(count)}
              disabled={running}
              ariaLabel={pick("Kart sayısı", "Card count")}
              onChange={(v) => {
                const n = Number(v) as CountChoice;
                if (COUNT_CHOICES.includes(n)) setCount(n);
              }}
              options={COUNT_CHOICES.map((n) => ({
                value: String(n),
                label: String(n),
              }))}
            />
          </div>

          <div>
            <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3">
              {pick("İçerik dili", "Content language")}
            </div>
            <SegmentedControl<ContentLangMode>
              value={effectiveLang}
              disabled={running}
              ariaLabel={pick("İçerik dili", "Content language")}
              onChange={setLangMode}
              options={[
                { value: "tr", label: pick("Türkçe", "Turkish") },
                { value: "en", label: pick("İngilizce", "English") },
                { value: "en_terms_tr", label: pick("EN terim·TR", "EN terms·TR") },
                ...(cardType === "qa" ? [{ value: "both" as const, label: pick("İkisi", "Both") }] : []),
              ]}
            />
            <p className="mt-1.5 text-[11.5px] text-ink-4">
              {effectiveLang === "both"
                ? pick(
                    "Kartlar hem Türkçe hem İngilizce üretilir; kart görünümünde tek tıkla geçiş yapabilirsin. (~2× üretim maliyeti.)",
                    "Cards are produced in both Turkish and English; switch with one click in the cards view. (~2× generation cost.)",
                  )
                : effectiveLang === "en_terms_tr"
                  ? pick(
                      "Açıklamalar Türkçe, teknik terimler İngilizce orijinal haliyle kalır.",
                      "Explanations in Turkish, technical terms kept in their original English form.",
                    )
                  : pick(
                      "Tüm içerik seçilen dilde üretilir.",
                      "All content is produced in the selected language.",
                    )}
              {cardType !== "qa"
                ? ` ${pick("Boşluk doldurma kartları tek dilde üretilir.", "Fill-in-the-blank cards are made in one language only.")}`
                : ""}
            </p>
          </div>

          <div className="rounded border border-rule bg-paper-2 p-3 text-[12px] text-ink-3">
            <div className="flex items-center justify-between gap-3">
              <span>
                {pick("Model", "Model")}:{" "}
                <code className="font-mono text-[11px] text-ink">
                  {chatOption?.label ?? modelId}
                </code>
              </span>
              <span className="font-mono text-[11px]">
                ~{estimateTokens.toLocaleString()} {pick("girdi tokenı", "input tokens")}
              </span>
            </div>
          </div>
        </div>
      </Modal>

      {proposal ? (
        <FlashcardProposalModal
          open
          onClose={() => {
            setProposal(null);
            onClose();
          }}
          workspaceId={workspaceId}
          sourceId={proposal.sourceId}
          cards={proposal.result.cards}
          langMode={proposal.langMode}
          estimatedCostUsd={proposal.result.estimatedCostUsd}
          {...(chatOption ? { presetId: chatOption.presetId } : {})}
          provenance={{
            kind: mode === "single" ? "chat" : "batch",
            ...(proposalChunkIds ? { chunkIds: proposalChunkIds } : {}),
            ...(threadId ? { threadId } : {}),
            model: proposal.result.model,
          }}
        />
      ) : null}
    </>
  );
}
