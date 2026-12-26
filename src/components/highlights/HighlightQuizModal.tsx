"use client";

import { ClipboardCheck, Loader2, Sparkles } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useQuizGeneration } from "@/components/quiz/use-quiz-generation";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useLocalePick } from "@/i18n/IntlProvider";
import { defaultContentLangMode, type ContentLangMode } from "@/lib/ai/content-language";
import { estimatedCostText, estimateInputTokens, OUTPUT_TOKENS_PER_ITEM } from "@/lib/ai/cost-text";
import { findChatOption } from "@/lib/ai/model-options";
import type { QuizMode } from "@/lib/ai/prompts/quiz-gen";
import { estimateQuizCost } from "@/lib/ai/quiz-gen";
import type { SourceRecord } from "@/lib/db/types";
import { highlightMaterial, linkToHighlights, type PlacedHighlight } from "@/lib/highlights/passages";
import { usePrefs } from "@/stores/prefs";

const COUNTS = ["5", "10", "15", "20"] as const;

type Props = {
  workspaceId: string;
  source: SourceRecord;
  highlights: readonly PlacedHighlight[];
  onClose: () => void;
  /** The quiz is stored and ready to open. */
  onStart: (sessionId: string) => void;
};

/** Quiz about the chosen highlights. Nothing is sent before the button is pressed. */
export function HighlightQuizModal({ workspaceId, source, highlights, onClose, onStart }: Props) {
  const pick = useLocalePick();
  const locale = usePrefs((s) => s.locale);
  const aiResponseLocale = usePrefs((s) => s.aiResponseLocale);
  const modelId = usePrefs((s) => s.modelBindings.chat);
  const option = findChatOption(modelId);
  const { generate, cancel, busy, error } = useQuizGeneration({ workspaceId, onStart });
  const [count, setCount] = useState<(typeof COUNTS)[number]>(highlights.length <= 3 ? "5" : "10");
  const [mode, setMode] = useState<QuizMode>("mcq");
  const [langMode, setLangMode] = useState<ContentLangMode>(() => defaultContentLangMode(aiResponseLocale, locale));
  const chunks = useMemo(() => highlightMaterial(highlights), [highlights]);
  const inputTokens = estimateInputTokens(chunks);
  const cost = estimateQuizCost(option?.modelId ?? modelId, {
    input_tokens: inputTokens,
    output_tokens: Number(count) * OUTPUT_TOKENS_PER_ITEM,
  });
  const close = busy ? cancel : onClose;

  function handleGenerate(): void {
    void generate({
      source,
      count: Number(count),
      mode,
      langMode,
      loadMaterial: async () => ({
        chunks,
        fromHighlights: true,
        requireCitations: true,
        link: (items) => linkToHighlights(items, highlights),
      }),
    });
  }

  return (
    <Modal
      open
      onClose={close}
      size="lg"
      title={
        <span className="flex items-center gap-2">
          <ClipboardCheck className="size-4 text-accent" aria-hidden />
          {pick("Vurgulardan quiz oluştur", "Create a quiz from highlights")}
        </span>
      }
      description={pick(
        `Sorular seçtiğin ${highlights.length} vurgudan hazırlanır.`,
        `Questions are made from the ${highlights.length} highlight${highlights.length === 1 ? "" : "s"} you picked.`,
      )}
      footer={
        <>
          <span className="mr-auto font-mono text-[11px] text-ink-3">
            {`${pick("Tahmini maliyet", "Estimated cost")}: ${estimatedCostText(cost, option?.presetId, pick)}`}
          </span>
          <Button size="sm" onClick={close}>{pick("İptal", "Cancel")}</Button>
          <Button size="sm" variant="accent" disabled={busy || !option} onClick={handleGenerate}>
            {busy
              ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden />
              : <Sparkles className="size-3.5" aria-hidden />}
            {busy ? pick("Sorular hazırlanıyor…", "Preparing questions…") : pick(`${count} soru üret`, `Generate ${count} questions`)}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={pick("Soru türü", "Question type")}>
          <SegmentedControl<QuizMode>
            value={mode}
            disabled={busy}
            ariaLabel={pick("Soru türü", "Question type")}
            onChange={setMode}
            options={[
              { value: "mcq", label: pick("Çoktan seçmeli", "Multiple choice") },
              { value: "open", label: pick("Açık uçlu", "Written answers") },
              { value: "mixed", label: pick("Karışık", "Mixed") },
            ]}
          />
        </Field>
        <Field label={pick("Soru sayısı", "Questions")}>
          <SegmentedControl
            value={count}
            disabled={busy}
            ariaLabel={pick("Soru sayısı", "Questions")}
            onChange={setCount}
            options={COUNTS.map((value) => ({ value, label: value }))}
          />
        </Field>
        <Field label={pick("İçerik dili", "Content language")}>
          <SegmentedControl<ContentLangMode>
            value={langMode}
            disabled={busy}
            ariaLabel={pick("İçerik dili", "Content language")}
            onChange={setLangMode}
            options={[
              { value: "tr", label: pick("Türkçe", "Turkish") },
              { value: "en", label: pick("İngilizce", "English") },
              { value: "en_terms_tr", label: pick("EN terim·TR", "EN terms·TR") },
              { value: "both", label: pick("İkisi", "Both") },
            ]}
          />
        </Field>
        <p className="flex flex-wrap items-center justify-between gap-3 rounded border border-rule bg-paper-2 p-3 text-[12px] text-ink-3">
          <span>{pick("Model", "Model")}: <code className="font-mono text-[11px] text-ink">{option?.label ?? modelId}</code></span>
          <span className="font-mono text-[11px]">~{inputTokens.toLocaleString()} {pick("girdi tokenı", "input tokens")}</span>
        </p>
        {error ? <p role="alert" className="rounded-xl border border-err/30 bg-err/10 p-3 text-sm text-ink">{error}</p> : null}
      </div>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3" aria-hidden>{label}</div>
      {children}
    </div>
  );
}
