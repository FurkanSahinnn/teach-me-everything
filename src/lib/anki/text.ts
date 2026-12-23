/** Anki's text export (`.txt`, `.csv`, `.tsv`), with or without header lines. */
import { buildClozeCards } from "@/lib/cloze/cloze";
import { htmlToMarkdown, plainToMarkdown } from "./html";
import { createResult } from "./result";
import { ANKI_LIMITS, AnkiError, MAX_SIDE_CHARS, type AnkiCard, type AnkiLimits, type MediaLabels, type ReadResult } from "./types";

const SEPARATORS: Record<string, string> = {
  tab: "\t", comma: ",", semicolon: ";", pipe: "|", space: " ", colon: ":",
};
// Far more columns than a note type has; the rest of a hostile row is ignored.
const MAX_COLUMNS = 500;
const LOOKS_LIKE_HTML = /<\/?(?:br|b|i|u|p|a|div|span|img|ul|ol|li|table|tr|td|em|strong|code|pre|font|sub|sup|hr)\b[^<>]*>|&(?:nbsp|amp|lt|gt|quot|#\d+);/i;

/** Quoted fields may hold the separator, line breaks and doubled quotes. */
function parseRows(text: string, separator: string, maxRows: number): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let started = false;
  const endRow = (): void => {
    row.push(field);
    if (row.some((value) => value.trim())) {
      if (result.length >= maxRows) throw new AnkiError("too_many");
      result.push(row);
    }
    row = [];
    field = "";
    started = false;
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[at + 1] === '"') {
        field += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"' && !started) {
      quoted = true;
      started = true;
    } else if (char === separator) {
      row.push(field);
      field = "";
      started = false;
    } else if (char === "\n") endRow();
    else {
      field += char;
      started = true;
    }
  }
  endRow();
  return result;
}

export function readAnkiText(
  content: string,
  fileName: string,
  options: { labels?: MediaLabels } & Partial<Pick<AnkiLimits, "maxNotes" | "maxCards" | "maxOutputChars">> = {},
): ReadResult {
  if (content.includes("\u0000")) throw new AnkiError("broken");
  let body = content.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const headers = new Map<string, string>();
  while (body.startsWith("#")) {
    const end = body.indexOf("\n");
    const line = body.slice(1, end < 0 ? undefined : end);
    const colon = line.indexOf(":");
    if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1));
    body = end < 0 ? "" : body.slice(end + 1);
  }

  const declared = headers.get("separator")?.trim().toLowerCase();
  const first = body.slice(0, body.indexOf("\n") + 1 || undefined);
  const separator = declared
    ? Object.hasOwn(SEPARATORS, declared) ? SEPARATORS[declared]! : declared[0]!
    : first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const html = headers.get("html")?.trim().toLowerCase();
  const isHtml = html ? html === "true" : LOOKS_LIKE_HTML.test(body);
  const convert = (value: string) => (isHtml ? htmlToMarkdown : plainToMarkdown)(value, options.labels);

  const column = (name: string): number => Number(headers.get(`${name} column`) ?? 0) - 1;
  const special = { guid: column("guid"), deck: column("deck"), type: column("notetype"), tags: column("tags") };
  const reserved = new Set(Object.values(special));
  const fallbackDeck = headers.get("deck")?.trim() || fileName.replace(/\.[^.]*$/, "");
  const globalTags = headers.get("tags") ?? "";

  const { result, add: collect } = createResult(options);
  parseRows(body, separator, options.maxNotes ?? ANKI_LIMITS.maxNotes).forEach((row, index) => {
    const fields = row.filter((_, position) => !reserved.has(position)).slice(0, MAX_COLUMNS).map(convert);
    const type = (row[special.type] ?? headers.get("notetype") ?? "").trim();
    const shared = {
      deck: row[special.deck]?.trim() || fallbackDeck,
      tags: `${globalTags} ${row[special.tags] ?? ""}`.split(/\s+/).filter(Boolean),
    };
    const [front, ...others] = fields;
    if (fields.some((field) => field.tooLong)) {
      result.skipped.tooLong += 1;
      return;
    }
    if (!front?.markdown) {
      result.skipped.emptyFront += 1;
      return;
    }
    if (front.onlyMedia) {
      result.skipped.imageOnly += 1;
      return;
    }
    const add = (card: Pick<AnkiCard, "question" | "answer" | "cloze">, media: boolean): void =>
      collect({ ...shared, ...card }, media);
    const join = (parts: typeof others): string => parts.map((part) => part.markdown).filter(Boolean).join("\n\n");
    const media = fields.some((field) => field.hasMedia);

    if (/\{\{c\d+::/.test(front.markdown)) {
      const extra = join(others);
      // Before building: every blank of a long text would repeat all of it.
      if (front.markdown.length > MAX_SIDE_CHARS || extra.length > MAX_SIDE_CHARS) {
        result.skipped.tooLong += 1;
        return;
      }
      const clozes = buildClozeCards(front.markdown);
      if (!clozes.length) result.skipped.cloze += 1;
      for (const entry of clozes) {
        add({
          question: entry.question,
          answer: extra ? `${entry.answer}\n\n${extra}` : entry.answer,
          cloze: { text: front.markdown, index: entry.index, noteKey: `row-${index}`, ...(extra ? { extra } : {}) },
        }, media);
      }
      return;
    }

    const optional = /optional|isteğe/i.test(type);
    const back = others[0]?.markdown ?? "";
    const reversed = /reversed|ters/i.test(type) && back !== "" && (!optional || Boolean(others[1]?.markdown));
    // Extra columns belong to the answer, except the switch of an optional reversed card.
    const answer = reversed && optional ? back : join(others);
    if (!answer) {
      result.skipped.emptyAnswer += 1;
      return;
    }
    add({ question: front.markdown, answer }, media);
    if (reversed) add({ question: answer, answer: front.markdown }, media);
  });
  return result;
}
