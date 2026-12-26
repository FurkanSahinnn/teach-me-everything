import katexPlugin from "@vscode/markdown-it-katex";
import MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import { balanceCodeFences } from "./balance-code-fences";
import { inlineHtmlAllowlistPlugin } from "./inline-html-allowlist";
import { obsidianPlugin } from "./obsidian-plugins";

// The same syntax as render.ts, so the text matches what the reader shows. A
// parser instead of regular expressions, because only a parser can tell the
// `*` and `_` of a formula or of code from those that mark emphasis.
const md: MarkdownIt = new MarkdownIt({ html: false, linkify: false });
// `text_join` would hide which characters were escaped.
md.disable(["code", "text_join"]);
md.use((katexPlugin as { default?: typeof katexPlugin }).default ?? katexPlugin);
md.use(obsidianPlugin);
md.use(inlineHtmlAllowlistPlugin);

const EMPHASIS = /^(?:em|strong|s|mark)_(?:open|close)$/;
/** Characters that Markdown writers escape. Others, as in `\,` or `\{`, are LaTeX without `$` signs. */
const ESCAPABLE = "*_`#~[]<>+-=.!$\\";

/** Markdown as readable text: markup is removed, formulas (with their `$` signs) and code stay as written. */
export function markdownToPlainText(markdown: string): string {
  const tokens = md.parse(balanceCodeFences(markdown.replace(/\r\n/g, "\n")), {});
  let out = "";
  let marker = "";
  let cells: string[] | null = null;
  let block = 0;
  let lastBlock = 0;

  function add(text: string): void {
    if (!text.trim()) return;
    // Items of a list and rows of a table belong together.
    if (out) out += block === lastBlock ? "\n" : "\n\n";
    out += marker + text;
    marker = "";
    lastBlock = block;
  }

  for (const token of tokens) {
    if (token.block && token.level === 0 && token.nesting >= 0) block += 1;
    if (token.type === "inline") {
      const text = inlineText(token.children ?? []);
      if (cells) cells.push(text);
      else add(text);
    } else if (token.type === "fence") {
      add(token.content.trimEnd());
    } else if (token.type.startsWith("math_")) {
      add(`$$\n${token.content.trim()}\n$$`);
    } else if (token.type === "list_item_open") {
      // Bullets go; a number can carry meaning, and may not be a list at all ("1905. yılda …").
      marker = token.info ? `${token.info}${token.markup} ` : "";
    } else if (token.type === "footnote_label") {
      marker = `[${token.content}] `;
    } else if (token.type === "tr_open") {
      cells = [];
    } else if (token.type === "tr_close") {
      add((cells ?? []).join(" | "));
      cells = null;
    }
  }
  return out.trim();
}

function inlineText(tokens: Token[]): string {
  const literal = literalSigns(tokens);
  return tokens.map((token) => {
    if (EMPHASIS.test(token.type)) return literal.has(token) ? token.markup : "";
    switch (token.type) {
      case "softbreak":
      case "hardbreak":
        return "\n";
      case "math_inline":
        return `$${token.content}$`;
      case "math_block":
      case "math_inline_block":
      case "math_inline_bare_block":
        return `$$${token.content}$$`;
      case "footnote_ref":
        return `[${token.content}]`;
      case "inline_html_open": {
        const { kind } = token.meta as { kind: string };
        return kind === "sup" ? "^" : kind === "sub" ? "_" : "";
      }
      case "text_special":
        return token.info === "escape" && !ESCAPABLE.includes(token.content) ? token.markup : token.content;
      default:
        return token.content;
    }
  }).join("");
}

/**
 * Markdown reads `a*b*c`, `a==b&&c==d` and `__init__` as emphasis. Signs with
 * a letter or digit on both outer sides, and double underscores around a
 * single identifier, are far more likely meant as written.
 */
function literalSigns(tokens: Token[]): Set<Token> {
  const literal = new Set<Token>();
  const open: number[] = [];
  tokens.forEach((token, index) => {
    if (!EMPHASIS.test(token.type)) return;
    if (token.nesting === 1) {
      open.push(index);
      return;
    }
    const start = open.pop();
    if (start === undefined) return;
    const before = neighbour(tokens, start, -1).at(-1) ?? "";
    const after = neighbour(tokens, index, 1).at(0) ?? "";
    const inner = tokens.slice(start + 1, index).map((t) => t.content).join("");
    const isInsideWord = /[\p{L}\p{N})\]]/u.test(before) && /[\p{L}\p{N}([]/u.test(after);
    if (isInsideWord || (token.markup === "__" && /^[a-z][a-z0-9_]*$/.test(inner))) {
      literal.add(tokens[start]!).add(token);
    }
  });
  return literal;
}

/** The text next to a sign, looking past other signs. */
function neighbour(tokens: Token[], from: number, step: 1 | -1): string {
  for (let index = from + step; ; index += step) {
    const token = tokens[index];
    if (!token) return "";
    const isSkipped = EMPHASIS.test(token.type) || (token.type === "text" && !token.content);
    if (!isSkipped) return token.content;
  }
}
