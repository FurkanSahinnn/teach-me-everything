import { resolveBilingualPair } from "@/lib/ai/content-language";
import { runTranslate, type RunTranslateArgs, type TranslateItem } from "@/lib/ai/translate";
import type { QuizItem } from "@/lib/quiz/types";

/**
 * Translates generated questions into the other language. Choices are flattened
 * to indexed keys (`choice_0`…) so the reassembly preserves index alignment with
 * `correctIndex` (which is shared, never duplicated).
 */
export async function translateQuizItems(
  source: readonly QuizItem[],
  { primary, translateTo, ...request }: { primary: "tr" | "en"; translateTo: "tr" | "en" } & Omit<RunTranslateArgs, "target" | "items">,
): Promise<{ items: QuizItem[]; partial: boolean }> {
  const tItems: TranslateItem[] = source.map((it, idx) => {
    const fields: Record<string, string> = { q: it.q };
    if (it.kind === "mcq") {
      if (it.explanation) fields.explanation = it.explanation;
      it.choices.forEach((c, k) => {
        fields[`choice_${k}`] = c;
      });
    } else {
      fields.rubric = it.rubric;
    }
    return { id: String(idx), fields };
  });
  const translated = await runTranslate({ ...request, target: translateTo, items: tItems });
  const items = source.map((it, idx): QuizItem => {
    const tr = translated.byId.get(String(idx));
    const qPair = resolveBilingualPair(primary, translateTo, it.q, tr?.q);
    if (it.kind === "mcq") {
      const choicesBase: string[] = [];
      const choicesEn: string[] = [];
      it.choices.forEach((c, k) => {
        const pair = resolveBilingualPair(
          primary,
          translateTo,
          c,
          tr?.[`choice_${k}`],
        );
        choicesBase.push(pair.base);
        choicesEn.push(pair.en ?? pair.base);
      });
      const explPair = it.explanation
        ? resolveBilingualPair(
            primary,
            translateTo,
            it.explanation,
            tr?.explanation,
          )
        : undefined;
      return {
        ...it,
        q: qPair.base,
        choices: choicesBase,
        correctIndex: it.correctIndex,
        ...(explPair ? { explanation: explPair.base } : {}),
        ...(qPair.en !== undefined ? { qEn: qPair.en } : {}),
        choicesEn,
        ...(explPair?.en !== undefined
          ? { explanationEn: explPair.en }
          : {}),
      };
    }
    const rubricPair = resolveBilingualPair(
      primary,
      translateTo,
      it.rubric,
      tr?.rubric,
    );
    return {
      ...it,
      q: qPair.base,
      rubric: rubricPair.base,
      ...(qPair.en !== undefined ? { qEn: qPair.en } : {}),
      ...(rubricPair.en !== undefined
        ? { rubricEn: rubricPair.en }
        : {}),
    };
  });
  return { items, partial: translated.partial };
}
