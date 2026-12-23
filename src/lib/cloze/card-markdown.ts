/**
 * Flashcard text → HTML. Cards were plain text before this, so only syntax that
 * is unlikely to be typed by accident is formatted: `**bold**`, `*italic*`,
 * code, fences, tables, links with a web address and `$…$` / `$$…$$` math.
 * Headings, lists, quotes, rules, `_` emphasis and HTML show as typed, and every
 * line break and indentation stays.
 *
 * SECURITY: `html: false` escapes all source HTML; the only markup comes from
 * markdown-it, KaTeX (untrusted apart from the two classes set here) and the
 * blank/answer spans below, so the result is safe to mount.
 */
import katexPlugin from "@vscode/markdown-it-katex";
import MarkdownIt from "markdown-it";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import { isRemoteUrl, remoteHost } from "@/lib/markdown/remote-url";
import { parseCloze } from "./cloze";

export type CardMarkdownOptions = {
  labels: { blank: string; hint: (hint: string) => string };
  /** Fill-in-the-blank: `text` is the marked sentence and `index` the asked number. */
  cloze?: { index: number; revealed: boolean };
  /** One line for lists: blocks and breaks flattened, no links or images. */
  compact?: boolean;
};

type Env = { compact: boolean; hints: (string | undefined)[]; labels: CardMarkdownOptions["labels"] };

// Private-use characters mark a deletion while Markdown and KaTeX parse the
// sentence around it: OPEN target-number MID hidden-words CLOSE.
const OPEN = "\uE000";
const MID = "\uE001";
const CLOSE = "\uE002";
const MARKERS = /[\uE000-\uE002]/g;
const DELETION = /\uE000(\d+)\uE001([\s\S]*?)\uE002/g;
// KaTeX takes seconds on a huge formula; past this it is shown as typed.
const MAX_FORMULA_CHARS = 5_000;
const BLANK_CLASS = "card-cloze-blank";
const ANSWER_CLASS = "card-cloze-answer";

const SPAN_BLANK = `${BLANK_CLASS} rounded-md border border-dashed border-accent bg-accent-wash px-2 text-accent-ink`;
const SPAN_ANSWER = `${ANSWER_CLASS} rounded-md px-1 font-semibold underline decoration-2 underline-offset-4`;
const REMOTE_IMAGE =
  "markdown-remote-image inline-flex items-baseline gap-1 rounded-[6px] border border-dashed border-rule-strong bg-paper-2 px-2 py-0.5 text-[0.9em] text-ink-3";

const md: MarkdownIt = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.disable(["code", "heading", "lheading", "hr", "blockquote", "list", "reference", "entity", "autolink", "escape"]);
// "main.py" and "node.js" are file names, not web addresses.
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
// Anything else in brackets, such as `arr[i](x)`, stays as typed.
md.validateLink = (url) => /^(https?:\/\/|mailto:|data:image\/)/i.test(url);

const useKatex = (katexPlugin as { default?: typeof katexPlugin }).default ?? katexPlugin;
md.use(useKatex, {
  throwOnError: false,
  strict: "ignore",
  trust: (context: { command: string; class?: string }) =>
    context.command === "\\htmlClass" && (context.class === BLANK_CLASS || context.class === ANSWER_CLASS),
});

const ESCAPABLE = "*_`$|~\\";
// Only what is markup here can be escaped, so `\d\.` and Windows paths survive.
md.inline.ruler.before("backticks", "card_escape", (state, silent) => {
  if (state.src[state.pos] !== "\\") return false;
  const next = state.src[state.pos + 1];
  // The Anki import writes `!\[` so that text is not taken for a picture.
  const picture = next === "[" && state.src[state.pos - 1] === "!";
  if (!next || next === "\\" || !(picture || ESCAPABLE.includes(next))) return false;
  if (!silent) state.pending += next;
  state.pos += 2;
  return true;
});

function literal(state: StateInline, silent: boolean, length: number): boolean {
  if (!silent) state.pending += state.src.slice(state.pos, state.pos + length);
  state.pos += length;
  return true;
}

// A `$` that reads as money or punctuation must not start a formula.
md.inline.ruler.before("math_inline", "card_dollar", (state, silent) => {
  const { src, pos } = state;
  if (src[pos] !== "$" || src[pos + 1] === "$" || src[pos - 1] === "$") return false;
  const before = src[pos - 1] ?? "";
  const after = src[pos + 1] ?? "";
  let close = src.indexOf("$", pos + 1);
  while (close > 0 && src[close - 1] === "\\") close = src.indexOf("$", close + 1);
  const money = /[\p{L}\p{N}]/u.test(before) || /[\s).,\]]/.test(after) || (close > 0 && /\s/.test(src[close - 1]!));
  return money ? literal(state, silent, 1) : false;
});

const SPACE = /^\s?$/;
const BEFORE_OPENER = /^[\s([{"'“‘]?$/;
const AFTER_CLOSER = /^[\s.,;:!?)\]}"'”’]?$/;

// `_` is for code names, and `*` between letters or digits is multiplication.
md.inline.ruler.before("emphasis", "card_literal_delimiters", (state, silent) => {
  const { src, pos } = state;
  const marker = src[pos];
  if (marker !== "*" && marker !== "_") return false;
  let length = 1;
  while (src[pos + length] === marker) length += 1;
  if (marker === "_") return literal(state, silent, length);
  const before = src[pos - 1] ?? "";
  const after = src[pos + length] ?? "";
  const opens = BEFORE_OPENER.test(before) && !SPACE.test(after);
  const pending = state.delimiters.some((delimiter) => delimiter.marker === 0x2a && delimiter.open);
  const closes = pending && !SPACE.test(before) && (length > 1 || AFTER_CLOSER.test(after));
  return opens || closes ? false : literal(state, silent, length);
});

md.renderer.rules.fence = (tokens, idx) =>
  `<pre class="markdown-code-block"><code>${md.utils.escapeHtml(tokens[idx]?.content ?? "")}</code></pre>\n`;
md.renderer.rules.code_inline = (tokens, idx) =>
  `<code class="markdown-inline-code">${md.utils.escapeHtml(tokens[idx]?.content ?? "")}</code>`;

md.renderer.rules.link_open = (tokens, idx, options, env: Env, self) => {
  if (env.compact) return "";
  const token = tokens[idx]!;
  if (isRemoteUrl(token.attrGet("href") ?? "")) {
    token.attrSet("target", "_blank");
    token.attrSet("rel", "noopener noreferrer");
  }
  return self.renderToken(tokens, idx, options);
};
md.renderer.rules.link_close = (tokens, idx, options, env: Env, self) =>
  env.compact ? "" : self.renderToken(tokens, idx, options);

// A remote image is a request the reader did not ask for: it stays a link naming
// the host until clicked (MarkdownPreview handles the click).
const defaultImage = md.renderer.rules.image!;
md.renderer.rules.image = (tokens, idx, options, env: Env, self) => {
  const token = tokens[idx]!;
  const url = token.attrGet("src") ?? "";
  if (env.compact) return md.utils.escapeHtml(token.content);
  if (!isRemoteUrl(url)) return defaultImage(tokens, idx, options, env, self);
  const label = md.utils.escapeHtml([token.content, remoteHost(url)].filter(Boolean).join(" · "));
  const safe = md.utils.escapeHtml(url);
  const attrs = `class="${REMOTE_IMAGE}" data-alt="${md.utils.escapeHtml(token.content)}" title="${safe}"`;
  const before = tokens.slice(0, idx);
  const linked = before.filter((t) => t.type === "link_open").length > before.filter((t) => t.type === "link_close").length;
  return linked
    ? `<span ${attrs}>${label} ↗</span>`
    : `<a ${attrs} href="${safe}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
};

// Inside a formula the blank and the revealed word have to be TeX.
for (const name of ["math_inline", "math_inline_block", "math_block"]) {
  const render = md.renderer.rules[name]!;
  md.renderer.rules[name] = (tokens, idx, options, env: Env, self) => {
    const token = tokens[idx]!;
    if (token.content.length > MAX_FORMULA_CHARS) {
      const delimiter = token.markup || "$";
      return md.utils.escapeHtml(`${delimiter}${token.content}${delimiter}`);
    }
    let blanks = 0;
    const content = token.content.replace(DELETION, (_match, at: string, body: string) => {
      if (body) return `\\htmlClass{${ANSWER_CLASS}}{\\underline{${body}}}`;
      blanks += 1;
      const hint = env.hints[Number(at)]?.replace(/[\\{}$&#^_%~]/g, "");
      return `\\htmlClass{${BLANK_CLASS}}{\\boxed{\\text{[${hint || "..."}]}}}`;
    });
    const original = token.content;
    token.content = content;
    const html = render(tokens, idx, options, env, self);
    token.content = original;
    const spoken = `<span class="sr-only">${md.utils.escapeHtml(env.labels.blank)}</span>`;
    return html + spoken.repeat(blanks);
  };
}

/** Turns the markers left outside formulas into spans, touching text only. */
function fillDeletions(html: string, env: Env): string {
  const escape = md.utils.escapeHtml;
  return html
    .split(/(<[^>]*>)/)
    .map((piece) => {
      if (piece.startsWith("<")) return piece.replace(MARKERS, "");
      return piece
        .replace(/\uE000(\d+)\uE001\uE002/g, (_match, at: string) => {
          const hint = env.hints[Number(at)];
          const spoken = hint ? env.labels.hint(hint) : env.labels.blank;
          return `<span class="${SPAN_BLANK}"><span aria-hidden="true">[${escape(hint ?? "...")}]</span><span class="sr-only">${escape(spoken)}</span></span>`;
        })
        .replace(/\uE000\d+\uE001/g, `<mark class="${SPAN_ANSWER}">`)
        .replace(/\uE002/g, "</mark>");
    })
    .join("");
}

function markDeletions(text: string, cloze: NonNullable<CardMarkdownOptions["cloze"]>): { source: string; hints: (string | undefined)[] } | null {
  const parsed = parseCloze(text);
  if (!parsed.ok) return null;
  const hints: (string | undefined)[] = [];
  const source = parsed.segments
    .map((segment) => {
      if (segment.kind === "text") return segment.text;
      if (segment.index !== cloze.index) return segment.answer;
      const at = hints.push(segment.hint) - 1;
      return `${OPEN}${at}${MID}${cloze.revealed ? segment.answer : ""}${CLOSE}`;
    })
    .join("");
  return { source, hints };
}

/** Whether a card shows differently from what was typed, so a preview is worth showing. */
export function hasCardFormatting(text: string): boolean {
  return /<(?!\/?(p|br)\b)/.test(renderCardHtml(text, { labels: { blank: "", hint: () => "" } }));
}

/** Markdown drops leading spaces; typed indentation has to stay visible. */
function keepIndentation(text: string): string {
  let fenced = false;
  let inMath = false;
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trimStart();
      if (/^(```|~~~)/.test(trimmed)) {
        fenced = !fenced;
        return line;
      }
      const wasInMath = inMath;
      if (!fenced && (line.match(/\$\$/g)?.length ?? 0) % 2 === 1) inMath = !inMath;
      if (fenced || wasInMath || trimmed.startsWith("$$") || trimmed === line || !trimmed) return line;
      const indent = line.slice(0, line.length - trimmed.length).replace(/\t/g, "    ");
      // The zero-width space keeps the parser from trimming the indentation.
      return `\u200B${"\u00A0".repeat(indent.length)}${trimmed}`;
    })
    .join("\n");
}

export function renderCardHtml(text: string, { labels, cloze, compact = false }: CardMarkdownOptions): string {
  let source = text.replace(/\r\n/g, "\n").replace(MARKERS, "");
  const marked = cloze ? markDeletions(source, cloze) : null;
  if (marked) source = marked.source;
  // An unpaired `$$` would swallow the rest of the card.
  if ((source.match(/\$\$/g)?.length ?? 0) % 2 === 1) source = source.replace(/\$\$/g, "\\$\\$");
  const env: Env = { compact, labels, hints: marked?.hints ?? [] };
  const html = compact
    ? md.renderInline(
      // Each run of spaces is read once: `\s*` next to the text it may precede
      // is retried from every position, which froze the card list on long runs.
      source
        .replace(/\$\$([\s\S]*?)\$\$/g, (_match, body: string) => `$${body.trim()}$`)
        .replace(/\s+/g, (space) => (space.includes("\n") ? " " : space)),
      env,
    )
    : md.render(keepIndentation(source), env);
  // No trailing newline, so the element's text is exactly the card's text.
  return (marked ? fillDeletions(html, env) : html).trim();
}
