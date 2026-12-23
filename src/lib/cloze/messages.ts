import type { ClozeErrorCode, WrapResult } from "./cloze";

type Pick = (tr: string, en: string) => string;
type Code = ClozeErrorCode | Extract<WrapResult, { ok: false }>["error"]["code"];

const MESSAGES: Record<Code, readonly [tr: string, en: string]> = {
  empty: ["Bir cümle yaz.", "Write a sentence."],
  no_cloze: [
    "Henüz boşluk yok. Bir kelime seçip “Gizle”ye bas.",
    "There is no blank yet. Select a word and press “Hide”.",
  ],
  unclosed: [
    "Bir boşluk kapatılmamış. Sonunda }} olmalı.",
    "A blank is not closed. It has to end with }}.",
  ],
  nested: ["Boşluk içine boşluk konamaz.", "A blank cannot contain another blank."],
  malformed: [
    "Boşluk yanlış yazılmış. Doğrusu: {{c1::kelime}}",
    "A blank is written wrongly. It should look like {{c1::word}}",
  ],
  empty_answer: ["Boşlukta gizlenecek bir kelime yok.", "A blank has no word to hide."],
  empty_selection: ["Önce gizlenecek kelimeyi seç.", "Select the word to hide first."],
  overlap: ["Seçimin bir kısmı zaten gizli.", "Part of the selection is already hidden."],
  unwrappable: [
    "Bu seçim tek başına gizlenemiyor. Kelimenin ya da formülün tamamını seç.",
    "This selection cannot be hidden on its own. Select the whole word or formula.",
  ],
};

export function clozeErrorMessage(code: Code, pick: Pick): string {
  const [tr, en] = MESSAGES[code];
  return pick(tr, en);
}
