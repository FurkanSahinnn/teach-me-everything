import { useEffect, useRef, useState } from "react";
import { truncatedNotice } from "@/components/quiz/truncated-notice";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { resolveChatCredentialForPreset } from "@/lib/ai/anthropic-credential";
import { deriveGenLocale, type ContentLangMode } from "@/lib/ai/content-language";
import { findChatOption } from "@/lib/ai/model-options";
import type { QuizGenInput, QuizMode } from "@/lib/ai/prompts/quiz-gen";
import { runQuizGen } from "@/lib/ai/quiz-gen";
import { createQuizSession } from "@/lib/db/quiz-sessions";
import type { SourceRecord } from "@/lib/db/types";
import { translateQuizItems } from "@/lib/quiz/translate-items";
import type { QuizItem } from "@/lib/quiz/types";
import { usePrefs } from "@/stores/prefs";

export type QuizMaterial = Pick<QuizGenInput, "chunks" | "fromHighlights" | "requireCitations"> & {
  /** Turns the passage numbers the model wrote into real chunk ids. */
  link: (items: QuizItem[]) => QuizItem[];
};

export type QuizGenerationRequest = {
  source: SourceRecord;
  count: number;
  mode: QuizMode;
  langMode: ContentLangMode;
  loadMaterial: () => Promise<QuizMaterial>;
};

/** Generates and stores a quiz about a source; `onStart` gets its id. Unmounting aborts the run. */
export function useQuizGeneration({ workspaceId, onStart }: {
  workspaceId: string;
  onStart: (sessionId: string) => void;
}): {
  generate: (request: QuizGenerationRequest) => Promise<void>;
  cancel: () => void;
  busy: boolean;
  error: string | null;
} {
  const pick = useLocalePick();
  const { toast } = useToast();
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  async function generate({ source, count, mode, langMode, loadMaterial }: QuizGenerationRequest): Promise<void> {
    if (controller.current) return;
    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    setError(null);
    try {
      const { link, ...material } = await loadMaterial();
      if (material.chunks.length === 0) {
        setError(
          pick(
            "Bu kaynak henüz hazırlanmamış. Lütfen kaynağı aç ve indekslenmesini bekle.",
            "This source isn't indexed yet. Open the source and let it finish indexing.",
          ),
        );
        return;
      }
      const { modelBindings, locale } = usePrefs.getState();
      const modelId = modelBindings.chat;
      const option = findChatOption(modelId);
      if (!option) {
        setError(pick(`Model bulunamadı: ${modelId}`, `Model not found: ${modelId}`));
        return;
      }
      const cred = await resolveChatCredentialForPreset(option.presetId);
      if (!cred) {
        setError(pick("Bu sağlayıcı için API anahtarı bulunamadı.", "No API key stored for this provider."));
        return;
      }
      const request = {
        signal: task.signal,
        modelId,
        apiKey: cred.apiKey,
        ...(cred.authKind ? { authKind: cred.authKind } : {}),
      };
      const { primary, keepEnglishTerms, translateTo } = deriveGenLocale(langMode, locale ?? "tr");
      task.signal.throwIfAborted();
      // One canonical generation produces the items + text in `primary`.
      const result = await runQuizGen({ ...request, ...material, source, locale: primary, count, mode, keepEnglishTerms });
      const { items, partial } = translateTo
        ? await translateQuizItems(result.items, {
            ...request, primary, translateTo, domainHint: pick("bir quiz", "a quiz"),
          })
        : { items: result.items, partial: false };

      task.signal.throwIfAborted();
      const session = await createQuizSession({
        workspaceId,
        sourceId: source.id,
        items: link(items),
        model: result.model,
        langMode,
      });
      if (result.truncated) toast(truncatedNotice(pick, result.items.length, count));
      if (partial) {
        toast({
          variant: "info",
          title: pick("Kısmi çeviri", "Partial translation"),
          description: pick(
            "Bazı sorular çevrilemedi; kaynak dilinde bırakıldı.",
            "Some questions couldn't be translated and kept the source language.",
          ),
        });
      }
      if (!task.signal.aborted) onStart(session.id);
    } catch (e) {
      if (task.signal.aborted) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      controller.current = null;
      setBusy(false);
    }
  }

  return { generate, cancel: () => controller.current?.abort(), busy, error };
}
