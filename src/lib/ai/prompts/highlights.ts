/** One passage the reader marked, before it is written into a prompt. */
export type HighlightPassage = {
  text: string;
  note?: string;
  /** Source text around the highlight, only so the model understands it. */
  context?: string;
};

/** Body of one numbered block: says plainly which part the reader marked. */
export function highlightPassageText({ text, note, context }: HighlightPassage): string {
  return [
    `<highlighted>\n${text}\n</highlighted>`,
    ...(note ? [`<reader_note>\n${note}\n</reader_note>`] : []),
    ...(context ? [`<context>\n${context}\n</context>`] : []),
  ].join("\n");
}

/** Rules for generators whose chunks were written by `highlightPassageText`. */
export function highlightRules(locale: "tr" | "en"): string[] {
  return locale === "tr"
    ? [
        "- Her chunk, okurun kaynakta işaretlediği bir pasajdır. Yalnızca `<highlighted>` içindeki vurgulanan metni sına.",
        "- `<context>` yalnızca vurguyu doğru anlaman içindir; sadece orada geçen bir bilgiyi sorma. `<reader_note>` okurun kendi notudur: neye önem verdiğini gösterir, kaynak sayılmaz.",
        "- Üretimi vurgulara dağıt. Vurgulanan metin istenen sayıya yetmiyorsa daha az üret; tekrar etme, uydurma.",
      ]
    : [
        "- Every chunk is a passage the reader marked in the source. Test only the highlighted text inside `<highlighted>`.",
        "- `<context>` is there only so you understand the highlight; never ask about something that appears only there. `<reader_note>` is the reader's own note: it shows what they care about and is not a source.",
        "- Spread the output over the highlights. If the highlighted text does not hold enough for the requested number, produce fewer; do not repeat or invent.",
      ];
}

/** Closes the user message, which otherwise asks for an exact number. */
export function highlightRequestSuffix(locale: "tr" | "en"): string {
  return locale === "tr"
    ? " Yalnızca vurgulanan metni sına; yetmiyorsa daha az üret."
    : " Test only the highlighted text, and produce fewer if it does not hold enough.";
}
