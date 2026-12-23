"use client";

import { EyeOff } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import { useLocalePick } from "@/i18n/IntlProvider";
import { buildClozeCards, nextClozeIndex, parseCloze, wrapCloze } from "@/lib/cloze/cloze";
import { clozeErrorMessage } from "@/lib/cloze/messages";
import { cn } from "@/lib/utils/cn";
import { CardText } from "./CardText";

export const CLOZE_TEXT_MAX = 4000;

/**
 * One sentence with blanks: the "Hide" action, mistakes in plain words and a
 * preview of every card the sentence makes.
 */
export function ClozeEditor({
  value,
  onChange,
  disabled = false,
  saved,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** The cards this sentence already has, so the preview can show what changes. */
  saved?: { index: number; answer: string }[];
  autoFocus?: boolean;
}) {
  const pick = useLocalePick();
  const textId = useId();
  const helpId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const cursor = useRef<number | null>(null);
  const [hideError, setHideError] = useState<string | null>(null);

  const parsed = parseCloze(value);
  const cards = buildClozeCards(value);
  // Nothing hidden yet is the normal state while writing, not a mistake.
  const textError = !parsed.ok && parsed.error.code !== "empty" && parsed.error.code !== "no_cloze"
    ? clozeErrorMessage(parsed.error.code, pick)
    : null;
  const tooLong = value.trim().length > CLOZE_TEXT_MAX;
  const error = hideError ?? textError;

  useLayoutEffect(() => {
    if (cursor.current === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [value]);

  function hide() {
    const area = field.current;
    if (!area || disabled) return;
    const index = nextClozeIndex(value, saved?.map((card) => card.index));
    const result = wrapCloze(value, area.selectionStart, area.selectionEnd, index);
    if (!result.ok) {
      setHideError(clozeErrorMessage(result.error.code, pick));
      return;
    }
    setHideError(null);
    cursor.current = result.selectionEnd;
    onChange(result.text);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label htmlFor={textId} className="block text-[12.5px] font-medium text-ink-2">{pick("Cümle", "Sentence")}</label>
        <Button size="sm" onClick={hide} disabled={disabled} aria-keyshortcuts="Control+Shift+H Meta+Shift+H">
          <EyeOff className="size-3.5" aria-hidden /> {pick("Gizle", "Hide")}
          <span className="hidden sm:inline"><Kbd>Ctrl+Shift+H</Kbd></span>
        </Button>
      </div>
      <textarea
        ref={field}
        id={textId}
        aria-describedby={helpId}
        aria-invalid={Boolean(textError) || tooLong}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        rows={4}
        onChange={(event) => {
          setHideError(null);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "h") {
            event.preventDefault();
            hide();
          }
        }}
        className={cn(
          "w-full resize-y rounded-[10px] border bg-paper px-3 py-2 text-[14px] text-ink",
          "focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25",
          textError || tooLong ? "border-err" : "border-rule hover:border-rule-strong",
        )}
      />
      <div className="flex items-start justify-between gap-3 text-[11.5px] text-ink-4">
        <p id={helpId}>
          {pick(
            "Cümleyi yaz, gizlemek istediğin kelimeyi seç ve “Gizle”ye bas. Her boşluk ayrı bir kart olur.",
            "Write a sentence, select the word to hide and press “Hide”. Each blank becomes its own card.",
          )}
        </p>
        <span className={cn("shrink-0", tooLong && "text-err")}>{value.trim().length} / {CLOZE_TEXT_MAX}</span>
      </div>
      {error ? <p role="alert" className="text-[12.5px] text-err">{error}</p> : null}
      {cards.length > 0 ? (
        <ul aria-label={pick("Kaydedilecek kartlar", "Cards to be saved")} className="space-y-2">
          {cards.map((card) => {
            const before = saved?.find((item) => item.index === card.index);
            return (
              <li key={card.index} className="rounded-[10px] border border-rule bg-paper-2 px-3 py-2">
                <div className="mb-1 flex items-center gap-2 font-mono text-[10.5px] text-ink-4">
                  <span>c{card.index}</span>
                  {saved && !before ? (
                    <span className="rounded border border-rule bg-paper px-1.5 py-0.5 text-accent-ink">{pick("Yeni kart", "New card")}</span>
                  ) : null}
                </div>
                <CardText className="text-[13.5px] break-words text-ink" text={value} cloze={{ index: card.index, revealed: false }} />
                <div className="mt-1 flex gap-1 text-xs text-ink-3">
                  <span className="shrink-0">{pick("Cevap", "Answer")}:</span>
                  <CardText className="break-words" text={card.answer} />
                </div>
                {before && before.answer !== card.answer ? (
                  <p className="mt-1 text-xs text-warn">
                    {pick(
                      `Cevap değişti, önceden “${before.answer}” idi. Tekrar geçmişi korunur. Bambaşka bir kelimeyse bu boşluğu kaldırıp “Gizle” ile yeniden ekle.`,
                      `Answer changed, it was “${before.answer}”. The review history is kept. If this is a different word, remove this blank and add it again with “Hide”.`,
                    )}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
