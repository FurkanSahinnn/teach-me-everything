/**
 * Anki field HTML to Markdown. A small tokenizer instead of a DOM library,
 * because the import runs in a Web Worker (no `DOMParser`) on untrusted files:
 * no HTML is ever passed through, only the Markdown written here.
 */
import { MAX_FIELD_CHARS, type MediaLabels } from "./types";

/**
 * Every pattern here has to stay linear: a field is untrusted and may repeat an
 * opening that never closes tens of thousands of times.
 */
export type MarkdownResult = { markdown: string; hasMedia: boolean; onlyMedia: boolean; tooLong?: true };

const MAX_CELLS = 10_000;
// Deeper formatting is ignored: each level copies the text inside it again.
const MAX_WRAP_DEPTH = 16;
const MAX_LIST_INDENT = 8;
const MAX_TABLE_DEPTH = 3;
const tooLong = (): MarkdownResult => ({ markdown: "", hasMedia: false, onlyMedia: false, tooLong: true });

const DEFAULT_LABELS: MediaLabels = { image: "görsel", sound: "ses" };

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", hellip: "…", mdash: "—", ndash: "–",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", times: "×", divide: "÷",
  plusmn: "±", deg: "°", micro: "µ", middot: "·", larr: "←", rarr: "→", harr: "↔", uarr: "↑", darr: "↓",
  le: "≤", ge: "≥", ne: "≠", infin: "∞", alpha: "α", beta: "β", gamma: "γ", delta: "δ", pi: "π",
  ccedil: "ç", Ccedil: "Ç", ouml: "ö", Ouml: "Ö", uuml: "ü", Uuml: "Ü", auml: "ä", szlig: "ß", eacute: "é",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
    if (name[0] !== "#") return Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : whole;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    // The converter's own placeholders cannot be written from outside.
    if (code >= 0xe000 && code <= 0xe002) return "";
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

// No part of a tag, quoted or not, runs into the next tag, so an unclosed `<`
// is given up on there instead of at the end of the field.
const TAG = /<!--[\s\S]*?(?:-->|$)|<\/?[a-zA-Z](?:"[^"<]*(?:<(?![a-zA-Z/!])[^"<]*)*"|'[^'<]*(?:<(?![a-zA-Z/!])[^'<]*)*'|[^'"<>])*>/g;

export function stripTags(html: string): string {
  return html.replace(/<br\s*\/?>|<\/(?:div|p)>/gi, "\n").replace(TAG, "");
}

function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return decodeEntities(match?.[1] ?? match?.[2] ?? match?.[3] ?? "");
}

function marker(label: string, source: string): string {
  if (/^data:/i.test(source)) return `[${label}]`;
  const name = (source.split(/[?#]/)[0] ?? "").split(/[\\/]/).pop() ?? "";
  const safe = name.replace(/[[\]()<>`*_|\u0000-\u001f]/g, "").slice(0, 60);
  return safe ? `[${label}: ${safe}]` : `[${label}]`;
}

const inlineMath = (body: string): string => `$${body}$`;
const blockMath = (body: string): string => `$$${body}$$`;

/** Replaces `open … close` pairs in one pass; an opener without a closer ends the search. */
function replacePairs(source: string, open: RegExp, close: RegExp, replace: (body: string, opener: string) => string): string {
  const opener = new RegExp(open, open.flags.includes("g") ? open.flags : `${open.flags}g`);
  const closer = new RegExp(close, close.flags.includes("g") ? close.flags : `${close.flags}g`);
  let out = "";
  let at = 0;
  for (let found = opener.exec(source); found; found = opener.exec(source)) {
    closer.lastIndex = opener.lastIndex;
    const end = closer.exec(source);
    if (!end) break;
    out += source.slice(at, found.index) + replace(source.slice(opener.lastIndex, end.index), found[0]);
    at = opener.lastIndex = closer.lastIndex;
  }
  return out + source.slice(at);
}

type MathForm = [open: RegExp, close: RegExp, wrap: (body: string, opener: string) => string];

const MATH_FORMS: MathForm[] = [
  // A LaTeX document fragment may bring its own dollar signs.
  [/\[latex\]/i, /\[\/latex\]/i, (body) => (body.includes("$") ? body : blockMath(body))],
  [/\[\$\$\]/, /\[\/\$\$\]/, blockMath],
  [/\[\$\]/, /\[\/\$\]/, inlineMath],
  [/<anki-mathjax[^<>]*>/i, /<\/anki-mathjax>/i, (body, opener) =>
    (/block\s*=\s*["']?true/i.test(opener) ? blockMath : inlineMath)(body)],
  [/\\\[/, /\\\]/, blockMath],
  [/\\\(/, /\\\)/, inlineMath],
];

/** Swaps every Anki math form for a placeholder, so the HTML pass cannot mangle it. */
function takeMath(source: string, stash: (value: string) => string): string {
  return MATH_FORMS.reduce((text, [open, close, wrap]) => replacePairs(text, open, close, (body, opener) => {
    // In a formula a space changes nothing, and `![` must not survive.
    const clean = decodeEntities(stripTags(body)).replaceAll("![", "! [").trim();
    return clean ? stash(wrap(clean, opener)) : "";
  }), source);
}

const SOUND = /\[sound:([^\][]*)\]/g;
// Imported text must never become a picture that loads something.
const escapePictures = (text: string): string => text.replaceAll("![", "!\\[");

/** For text files that say they are not HTML: only math and sounds change. */
export function plainToMarkdown(text: string, labels: MediaLabels = DEFAULT_LABELS): MarkdownResult {
  if (text.length > MAX_FIELD_CHARS) return tooLong();
  let hasMedia = false;
  const math = MATH_FORMS.filter(([open]) => !/latex|mathjax/.test(open.source))
    .reduce((current, [open, close, wrap]) => replacePairs(current, open, close, (body, opener) => wrap(body.trim(), opener)), text)
    .replace(SOUND, (_, name: string) => {
      hasMedia = true;
      return marker(labels.sound, name);
    });
  const markdown = tidy(escapePictures(math));
  return { markdown, ...mediaFlags(markdown, labels, hasMedia) };
}

function trimLineEnd(line: string): string {
  let end = line.length;
  while (end > 0 && (line[end - 1] === " " || line[end - 1] === "\t")) end -= 1;
  return line.slice(0, end);
}

function tidy(out: string): string {
  return out
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map(trimLineEnd)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function trimNewlines(text: string): string {
  let start = 0;
  let end = text.length;
  while (text[start] === "\n") start += 1;
  while (end > start && text[end - 1] === "\n") end -= 1;
  return text.slice(start, end);
}

/** A fence longer than any run of backticks inside, so the code cannot end it. */
function fenced(code: string, language: string): string {
  const longest = (code.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 2);
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${code}\n${fence}`;
}

type Open = { tag: string; at: number; href?: string };
type Table = { rows: string[][]; cell: number | null };

const WRAP: Record<string, string> = { b: "**", strong: "**", i: "*", em: "*", code: "`" };
const DROPPED = new Set(["script", "style", "head", "template", "noscript", "title", "iframe", "object", "svg", "video", "audio"]);
const PARAGRAPH = /^(p|blockquote|h[1-6])$/;
const LINE = /^(div|section|article|header|footer|figure|figcaption|center|dt|dd)$/;

export function htmlToMarkdown(html: string, labels: MediaLabels = DEFAULT_LABELS): MarkdownResult {
  if (html.length > MAX_FIELD_CHARS) return tooLong();
  const stashed: { value: string; code: boolean }[] = [];
  const stash = (value: string, code = false): string => `\ue000${stashed.push({ value, code }) - 1}\ue001`;
  let hasMedia = false;
  const media = (label: string, name: string): string => {
    hasMedia = true;
    return stash(marker(label, name));
  };
  const source = takeMath(html.replace(/[\ue000-\ue002\u0000]/g, ""), stash)
    .replace(SOUND, (_, name: string) => media(labels.sound, name));

  // Pieces, never empty: reading the end of one growing string after every tag
  // would copy the whole of it each time.
  const out: string[] = [];
  const emit = (text: string): void => {
    if (text) out.push(text);
  };
  const lastChar = (): string => {
    const piece = out[out.length - 1];
    return piece ? piece[piece.length - 1]! : "";
  };
  const open: Open[] = [];
  const lists: { ordered: boolean; next: number }[] = [];
  const tables: Table[] = [];
  let cells = 0;
  let ignoredTables = 0;

  const trimSpaces = (): void => {
    while (lastChar() === " ") {
      const piece = out.pop()!;
      let end = piece.length;
      while (end > 0 && piece[end - 1] === " ") end -= 1;
      emit(piece.slice(0, end));
    }
  };
  /** Ends the current line (`count` 1) or paragraph (2). */
  const breakLine = (count: number): void => {
    trimSpaces();
    if (!out.length) return;
    let have = 0;
    for (let index = out.length - 1; index >= 0 && have < count; index -= 1) {
      const piece = out[index]!;
      let at = piece.length;
      while (at > 0 && have < count && piece[at - 1] === "\n") {
        at -= 1;
        have += 1;
      }
      if (at > 0) break;
    }
    emit("\n".repeat(count - have));
  };
  const write = (raw: string): void => {
    if (!raw) return;
    let text = decodeEntities(raw.replace(/[ \t\r\n\f]+/g, " "));
    if (!out.length || lastChar() === "\n" || lastChar() === " ") text = text.replace(/^ /, "");
    emit(text);
  };
  const closeCell = (): void => {
    const table = tables[tables.length - 1];
    if (!table || table.cell === null) return;
    const cell = out.splice(table.cell).join("").trim()
      // One pass over each run of spaces; `\s*\n\s*` would rescan it from every position.
      .replace(/\s+/g, (space) => (space.includes("\n") ? " " : space))
      .replaceAll("|", "\\|");
    table.cell = null;
    table.rows[table.rows.length - 1]?.push(cell);
  };
  const close = (name: string): void => {
    let index = open.length - 1;
    while (index >= 0 && open[index]!.tag !== name) index -= 1;
    if (index < 0) return;
    const { at, href } = open[index]!;
    open.length = index;
    const segment = out.splice(at).join("");
    const core = segment.trim();
    let wrapped = core;
    if (core && !core.includes("\n\n")) {
      if (name !== "a") {
        const mark = WRAP[name]!;
        wrapped = `${mark}${core}${mark}`;
      } else if (href && /^https?:\/\//i.test(href) && core !== href) {
        wrapped = `[${core}](${href.replaceAll("(", "%28").replaceAll(")", "%29").replace(/\s/g, "%20")})`;
      }
    }
    if (wrapped === core) {
      emit(segment);
      return;
    }
    const lead = segment.slice(0, segment.length - segment.trimStart().length);
    const trail = segment.slice(segment.trimEnd().length);
    emit(lead + wrapped + trail);
  };

  const tags = new RegExp(TAG);
  let last = 0;
  for (let match = tags.exec(source); match; match = tags.exec(source)) {
    write(source.slice(last, match.index));
    last = tags.lastIndex;
    const tag = match[0];
    if (tag.startsWith("<!--")) continue;
    const closing = tag[1] === "/";
    const name = /^<\/?([^\s/>]+)/.exec(tag)![1]!.toLowerCase();

    if (!closing && (DROPPED.has(name) || name === "pre")) {
      const end = new RegExp(`</${name}\\s*>`, "ig");
      end.lastIndex = last;
      const found = end.exec(source);
      const inner = source.slice(last, found ? found.index : source.length);
      tags.lastIndex = last = found ? end.lastIndex : source.length;
      if (name === "pre") {
        const language = /class\s*=\s*["'][^"']*language-([\w+#-]+)/i.exec(inner)?.[1] ?? "";
        const code = trimNewlines(decodeEntities(inner.replace(/<br\s*\/?>/gi, "\n").replace(TAG, "")));
        breakLine(1);
        // Stashed so the blank-line tidying below leaves the code alone.
        emit(stash(fenced(code, language), true));
        breakLine(1);
      } else if (name === "svg" || name === "object") {
        emit(media(labels.image, attribute(tag, "data")));
      } else if (name === "video" || name === "audio") {
        emit(media(labels.sound, attribute(tag, "src")));
      }
      continue;
    }

    if (name === "br") {
      trimSpaces();
      emit("\n");
    } else if (name === "img" || name === "embed") emit(media(labels.image, attribute(tag, "src")));
    else if (name === "hr") {
      breakLine(2);
      emit("---");
      breakLine(2);
    } else if (Object.hasOwn(WRAP, name) || name === "a") {
      if (closing) close(name);
      else if (open.length < MAX_WRAP_DEPTH) {
        open.push({ tag: name, at: out.length, ...(name === "a" ? { href: attribute(tag, "href") } : {}) });
      }
    } else if (PARAGRAPH.test(name)) {
      breakLine(2);
      if (!closing && name.startsWith("h")) emit("#".repeat(Number(name[1])) + " ");
    } else if (LINE.test(name)) breakLine(1);
    else if (name === "ul" || name === "ol") {
      if (closing) {
        lists.pop();
        breakLine(lists.length ? 1 : 2);
      } else {
        breakLine(lists.length ? 1 : 2);
        lists.push({ ordered: name === "ol", next: Number(attribute(tag, "start")) || 1 });
      }
    } else if (name === "li" && !closing) {
      breakLine(1);
      const list = lists[lists.length - 1];
      const indent = "  ".repeat(Math.min(MAX_LIST_INDENT, Math.max(0, lists.length - 1)));
      emit(indent + (list?.ordered ? `${list.next++}. ` : "- "));
    } else if (name === "table") {
      if (!closing) {
        breakLine(2);
        if (tables.length < MAX_TABLE_DEPTH) tables.push({ rows: [], cell: null });
        else ignoredTables += 1;
        continue;
      }
      if (ignoredTables > 0) {
        ignoredTables -= 1;
        continue;
      }
      closeCell();
      const rows = tables.pop()?.rows.filter((row) => row.length) ?? [];
      const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
      // Short rows are padded, so the output is as large as width times height.
      cells += width * rows.length;
      if (cells > MAX_CELLS) return tooLong();
      const line = (row: string[]): string => `| ${Array.from({ length: width }, (_, i) => row[i] ?? "").join(" | ")} |`;
      if (rows.length) {
        breakLine(2);
        emit([line(rows[0]!), line(Array<string>(width).fill("---")), ...rows.slice(1).map(line)].join("\n"));
      }
      breakLine(2);
    } else if (ignoredTables > 0) {
      continue;
    } else if (name === "tr") {
      closeCell();
      if (!closing) tables[tables.length - 1]?.rows.push([]);
    } else if (name === "td" || name === "th") {
      closeCell();
      const table = tables[tables.length - 1];
      if (!closing && table) {
        if (!table.rows.length) table.rows.push([]);
        table.cell = out.length;
      }
    }
  }
  write(source.slice(last));

  // Only a placeholder made before this one can be inside it.
  const restore = (text: string, code: boolean, below = stashed.length): string =>
    text.replace(/\ue000(\d+)\ue001/g, (whole, digits: string) => {
      const index = Number(digits);
      const entry = index < below ? stashed[index] : undefined;
      if (!entry) return "";
      return entry.code && !code ? whole : restore(entry.value, code, index);
    });
  // Code blocks come back last: inside them `![` is just text.
  const markdown = restore(escapePictures(restore(tidy(out.join("")), false)), true);
  return { markdown, ...mediaFlags(markdown, labels, hasMedia) };
}

function mediaFlags(markdown: string, labels: MediaLabels, hasMedia: boolean): Pick<MarkdownResult, "hasMedia" | "onlyMedia"> {
  const markers = new RegExp(`\\[(?:${labels.image}|${labels.sound})(?::[^\\][]*)?\\]`, "g");
  return { hasMedia, onlyMedia: hasMedia && !markdown.replace(markers, "").replace(/[\s*_`|#-]/g, "") };
}
