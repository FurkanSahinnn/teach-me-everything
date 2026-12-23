import { resolveChatCredentialForPreset } from "@/lib/ai/anthropic-credential";
import { findChatOption } from "@/lib/ai/model-options";
import { runQuizEval } from "@/lib/ai/quiz-eval";
import { saveQuizOpenVerdict } from "@/lib/db/quiz-sessions";
import type { QuizSessionRecord } from "@/lib/quiz/types";
import { usePrefs } from "@/stores/prefs";

/** Evaluate a saved written answer and store the verdict. Shared by the running
 *  quiz and the result view, so a failed evaluation can be retried in both. */
export async function gradeOpenAnswer({ session, index, submitted, view, pick, signal }: {
  session: QuizSessionRecord;
  index: number;
  submitted: { text: string; answeredAt: number };
  view: "tr" | "en";
  pick: (tr: string, en: string) => string;
  signal: AbortSignal;
}): Promise<void> {
  const item = session.items[index];
  if (item?.kind !== "open") return;
  const { modelBindings, locale } = usePrefs.getState();
  const modelId = modelBindings.summary;
  const option = findChatOption(modelId);
  if (!option) throw new Error(pick("Değerlendirme modelini Ayarlar’dan seç.", "Choose an evaluation model in Settings."));
  const credential = await resolveChatCredentialForPreset(option.presetId);
  if (!credential) throw new Error(pick("Değerlendirme sağlayıcısı için Ayarlar’da bir anahtar ekle.", "Add a credential for the evaluation provider in Settings."));
  signal.throwIfAborted();
  const verdict = await runQuizEval({
    modelId,
    apiKey: credential.apiKey,
    ...(credential.authKind ? { authKind: credential.authKind } : {}),
    question: view === "en" ? item.qEn ?? item.q : item.q,
    rubric: view === "en" ? item.rubricEn ?? item.rubric : item.rubric,
    userAnswer: submitted.text,
    locale: session.langMode === "en" ? "en"
      : session.langMode === "both" ? view
      : session.langMode ? "tr" : locale,
    signal,
  });
  signal.throwIfAborted();
  await saveQuizOpenVerdict(session.id, index, submitted, verdict);
}
