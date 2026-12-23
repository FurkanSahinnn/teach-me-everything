/**
 * Fill-in-the-blank ("cloze") text in Anki markup: `{{c1::word}}` or
 * `{{c1::word::hint}}`. Each number becomes one card; deletions that share a
 * number are asked together. Pure: no storage, no UI. Also the shared ground for
 * importing and exporting Anki cloze notes.
 *
 * Braces inside a deletion are counted, so LaTeX such as `{{c1::\frac{a}{b}}}`
 * stays whole. Nested deletions are not supported and are reported as an error.
 */

export type ClozeSegment =
  | { kind: "text"; text: string }
  /** `start`/`end` are offsets of the whole `{{c…}}` markup in the source text. */
  | { kind: "cloze"; index: number; answer: string; hint?: string; start: number; end: number };

export type ClozeErrorCode =
  | "empty"
  | "no_cloze"
  | "unclosed"
  | "nested"
  | "malformed"
  | "empty_answer";

export type ClozeError = { code: ClozeErrorCode };

export type ClozeParseResult =
  | { ok: true; segments: ClozeSegment[] }
  | { ok: false; error: ClozeError };

export type ClozeCardText = { index: number; question: string; answer: string };

export type ClozePart = { target: boolean; text: string; hint?: string };

export type WrapResult =
  | { ok: true; text: string; selectionStart: number; selectionEnd: number }
  | { ok: false; error: { code: ClozeErrorCode | "empty_selection" | "overlap" | "unwrappable" } };

const OPENING = /\{\{c([1-9]\d{0,2})::/y;
// Something that was meant as a deletion but is written wrongly.
const BROKEN_OPENING = /\{\{c\d*:/y;

function openingAt(text: string, at: number): { index: number; length: number } | null {
  OPENING.lastIndex = at;
  const match = OPENING.exec(text);
  return match ? { index: Number(match[1]), length: match[0].length } : null;
}

function brokenAt(text: string, at: number): boolean {
  BROKEN_OPENING.lastIndex = at;
  return BROKEN_OPENING.test(text);
}

type Body = { answer: string; hint?: string; end: number };

function readBody(text: string, from: number): Body | ClozeError {
  let depth = 0;
  let split = -1;
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (char === "\\") {
      // An escaped character (`\{`, `\}`, `\\`) never opens or closes anything.
      i += 1;
    } else if (char === "{") {
      if (openingAt(text, i)) return { code: "nested" };
      depth += 1;
    } else if (char === "}") {
      if (depth > 0) depth -= 1;
      else if (text[i + 1] === "}") {
        const answer = text.slice(from, split === -1 ? i : split);
        if (!answer.trim()) return { code: "empty_answer" };
        const hint = split === -1 ? "" : text.slice(split + 2, i).trim();
        return { answer, ...(hint ? { hint } : {}), end: i + 2 };
      }
    } else if (char === ":" && depth === 0 && split === -1 && text[i + 1] === ":") {
      split = i;
      i += 1;
    }
  }
  return { code: "unclosed" };
}

function scan(text: string): ClozeParseResult {
  const segments: ClozeSegment[] = [];
  let plainFrom = 0;
  const pushPlain = (to: number) => {
    if (to > plainFrom) segments.push({ kind: "text", text: text.slice(plainFrom, to) });
  };
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== "{") continue;
    const opening = openingAt(text, i);
    if (!opening) {
      if (brokenAt(text, i)) return { ok: false, error: { code: "malformed" } };
      continue;
    }
    const body = readBody(text, i + opening.length);
    if ("code" in body) return { ok: false, error: body };
    pushPlain(i);
    segments.push({ kind: "cloze", index: opening.index, start: i, ...body });
    plainFrom = body.end;
    i = body.end - 1;
  }
  pushPlain(text.length);
  return { ok: true, segments };
}

/** Parses and validates a text. A text without any deletion is an error. */
export function parseCloze(text: string): ClozeParseResult {
  if (!text.trim()) return { ok: false, error: { code: "empty" } };
  const result = scan(text);
  if (result.ok && !result.segments.some((segment) => segment.kind === "cloze")) {
    return { ok: false, error: { code: "no_cloze" } };
  }
  return result;
}

function indexesOf(segments: ClozeSegment[]): number[] {
  const found = new Set<number>();
  for (const segment of segments) if (segment.kind === "cloze") found.add(segment.index);
  return [...found].sort((a, b) => a - b);
}

/** The deletion numbers of a valid text, ascending; `[]` for an invalid one. */
export function clozeIndexes(text: string): number[] {
  const result = parseCloze(text);
  return result.ok ? indexesOf(result.segments) : [];
}

/**
 * One past the highest number written so far, even in an unfinished text.
 * `taken` are the numbers of saved cards: a new blank must not reuse the number
 * of one that was removed, or it would inherit that card's review history.
 */
export function nextClozeIndex(text: string, taken: number[] = []): number {
  let highest = Math.max(0, ...taken);
  for (const match of text.matchAll(/\{\{c(\d{1,3})::/g)) highest = Math.max(highest, Number(match[1]));
  return highest + 1;
}

function partsOf(segments: ClozeSegment[], index: number): ClozePart[] {
  const parts: ClozePart[] = [];
  for (const segment of segments) {
    const target = segment.kind === "cloze" && segment.index === index;
    const text = segment.kind === "text" ? segment.text : segment.answer;
    const last = parts.at(-1);
    if (!target && last && !last.target) {
      last.text += text;
      continue;
    }
    const hint = segment.kind === "cloze" && target ? segment.hint : undefined;
    parts.push({ target, text, ...(hint ? { hint } : {}) });
  }
  return parts;
}

/**
 * The sentence as plain parts, with the deletions asked by card `index` marked
 * as targets. `null` when the text is invalid or has no such number.
 */
export function clozeParts(text: string, index: number): ClozePart[] | null {
  const result = parseCloze(text);
  if (!result.ok || !indexesOf(result.segments).includes(index)) return null;
  return partsOf(result.segments, index);
}

/** The whole sentence with every deletion shown; the text itself if invalid. */
export function clozeRevealedText(text: string): string {
  const result = parseCloze(text);
  if (!result.ok) return text;
  return result.segments.map((segment) => (segment.kind === "text" ? segment.text : segment.answer)).join("");
}

/**
 * The plain `question` / `answer` of every card a text makes, in number order:
 * the question hides the asked words as `[...]` (or `[hint]`) and shows the
 * other deletions; the answer lists the hidden words, followed by the extra note
 * after a blank line. `[]` for an invalid text.
 */
export function buildClozeCards(text: string, extra = ""): ClozeCardText[] {
  const result = parseCloze(text);
  if (!result.ok) return [];
  return indexesOf(result.segments).map((index) => {
    const parts = partsOf(result.segments, index);
    return {
      index,
      question: parts.map((part) => (part.target ? `[${part.hint ?? "..."}]` : part.text)).join(""),
      answer: [[...new Set(parts.filter((part) => part.target).map((part) => part.text))].join(", "), extra.trim()]
        .filter(Boolean)
        .join("\n\n"),
    };
  });
}

/**
 * Turns the selected range into the deletion `{{cN::…}}` (N defaults to the next
 * free number). Refuses a range that would not come out as exactly those words.
 */
export function wrapCloze(text: string, start: number, end: number, index = nextClozeIndex(text)): WrapResult {
  const raw = text.slice(start, end);
  const selected = raw.trim();
  if (!selected) return { ok: false, error: { code: "empty_selection" } };
  const from = start + (raw.length - raw.trimStart().length);
  const to = from + selected.length;

  const current = scan(text);
  if (!current.ok) return { ok: false, error: current.error };
  const overlaps = current.segments.some(
    (segment) => segment.kind === "cloze" && from < segment.end && to > segment.start,
  );
  if (overlaps) return { ok: false, error: { code: "overlap" } };

  const markup = `{{c${index}::${selected}}}`;
  const next = text.slice(0, from) + markup + text.slice(to);
  const wrapped = scan(next);
  const intact = wrapped.ok && wrapped.segments.some(
    (segment) => segment.kind === "cloze" && segment.start === from && segment.answer === selected,
  );
  if (!intact) return { ok: false, error: { code: "unwrappable" } };
  const cursor = from + markup.length;
  return { ok: true, text: next, selectionStart: cursor, selectionEnd: cursor };
}
