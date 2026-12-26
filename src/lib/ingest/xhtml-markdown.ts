// XHTML of an e-book chapter → Markdown blocks.

import { cleanText, code, em, fence, formulaText, heading, LINE_BREAK, listItem, paragraph, quote, script, strong, table, tex } from "./document-markdown";
import { child, descendants, elements, textOf, type XmlNode } from "./xml";

const SKIPPED = new Set(["head", "script", "style", "template", "nav", "svg", "audio", "video", "iframe", "object", "canvas", "img", "rt", "rp"]);
const BLOCK = new Set([
  "address", "article", "aside", "blockquote", "body", "center", "dd", "details", "div", "dl", "dt", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "html", "li", "main", "ol", "p", "pre", "section",
  "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
]);
/** Deeper lists and quotes are flattened: every level repeats its indentation on every line. */
const MAX_INDENT = 8;
const MAX_COLUMNS = 60;

export function xhtmlToMarkdown(root: XmlNode): string[] {
  // `<a><h1>…</h1></a>`: an inline element around blocks counts as a block itself.
  const blocky = new Set<XmlNode>();
  const mark = (node: XmlNode): boolean => {
    let found = false;
    for (const item of elements(node)) if (mark(item)) found = true;
    if (found) blocky.add(node);
    return found || BLOCK.has(node.name);
  };
  mark(root);
  const isBlock = (node: XmlNode): boolean => BLOCK.has(node.name) || blocky.has(node);

  function blocks(parent: XmlNode, depth: number): string[] {
    const out: string[] = [];
    let line = "";
    const flush = (): void => {
      const text = paragraph(line);
      if (text) out.push(text);
      line = "";
    };
    for (const item of parent.children) {
      if (typeof item === "string") line += cleanText(item);
      else if (isSkipped(item)) continue;
      else if (isBlock(item)) {
        flush();
        out.push(...block(item, depth));
      } else line += inline(item);
    }
    flush();
    return out;
  }

  function block(node: XmlNode, depth: number): string[] {
    const level = /^h([1-6])$/.exec(node.name)?.[1];
    if (level) return [heading(Number(level), inlineChildren(node))].filter(Boolean);
    switch (node.name) {
      case "hr":
        return ["---"];
      case "pre": {
        const text = cleanText(preformatted(node)).replace(/^\s*\n|\s+$/g, "");
        const language = /\blang(?:uage)?-([\w+#.-]+)/.exec([node, ...elements(node, "code")].map((item) => item.attrs.class ?? "").join(" "))?.[1];
        return text ? [fence(text.replaceAll(LINE_BREAK, "\n"), language)] : [];
      }
      case "blockquote": {
        const inner = blocks(node, depth + 1);
        return depth >= MAX_INDENT || !inner.length ? inner : [quote(inner.join("\n\n"))];
      }
      case "ul":
      case "ol":
        return depth >= MAX_INDENT ? blocks(node, depth) : list(node, depth);
      case "dl":
        return definitions(node, depth);
      case "table":
        return tableBlocks(node, depth);
      default:
        return blocks(node, depth);
    }
  }

  function list(node: XmlNode, depth: number): string[] {
    let number = integer(node.attrs.start) ?? 1;
    const items: string[] = [];
    for (const item of elements(node)) {
      if (isSkipped(item)) continue;
      const parts = blocks(item, depth + 1);
      if (!parts.length) continue;
      number = integer(item.attrs.value) ?? number;
      const text = parts.reduce((all, part) => `${all}${/^(?:- |\d+\. )/.test(part) ? "\n" : "\n\n"}${part}`);
      items.push(listItem(node.name === "ol" ? `${Math.max(0, number)}.` : "-", text));
      number += 1;
    }
    return items.length ? [items.join("\n")] : [];
  }

  function definitions(node: XmlNode, depth: number): string[] {
    const out: string[] = [];
    let term = "";
    // EPUB 3 allows each pair to sit in a `div`.
    for (const item of elements(node).flatMap((entry) => (entry.name === "div" ? elements(entry) : [entry]))) {
      if (item.name === "dt") {
        term += (term && ", ") + paragraph(inlineChildren(item), { flat: true, plain: true });
        continue;
      }
      const [first, ...rest] = blocks(item, depth);
      out.push([term && `**${term}:**`, first].filter(Boolean).join(" "), ...rest);
      term = "";
    }
    if (term) out.push(term);
    return out.filter(Boolean);
  }

  function tableBlocks(node: XmlNode, depth: number): string[] {
    const rows = elements(node).flatMap((part) => (part.name === "tr" ? [part] : /^t(?:head|body|foot)$/.test(part.name) ? elements(part, "tr") : []));
    const grid: string[][] = [];
    // Column → rows still covered by a cell that spans down.
    const covered = new Map<number, number>();
    for (const row of rows) {
      const cells: string[] = [];
      const skip = (): void => {
        for (let rest = covered.get(cells.length); rest; rest = covered.get(cells.length)) {
          covered.set(cells.length, rest - 1);
          cells.push("");
        }
      };
      for (const cell of elements(row).filter((item) => item.name === "td" || item.name === "th")) {
        skip();
        if (cells.length >= MAX_COLUMNS) break;
        const down = Number.parseInt(cell.attrs.rowspan ?? "", 10) || 1;
        const across = Math.min(MAX_COLUMNS - cells.length, Math.max(1, Number.parseInt(cell.attrs.colspan ?? "", 10) || 1));
        for (let column = 0; column < across; column += 1) {
          if (down > 1) covered.set(cells.length, down - 1);
          cells.push(column ? "" : paragraph(inlineChildren(cell), { flat: true }));
        }
      }
      skip();
      grid.push(cells);
    }
    // One column, or a table inside a table, is page layout rather than data.
    if (Math.max(0, ...grid.map((row) => row.length)) < 2 || descendants(node, "table").length) {
      return rows.flatMap((row) => elements(row).flatMap((cell) => blocks(cell, depth)));
    }
    const caption = child(node, "caption");
    return [caption ? paragraph(inlineChildren(caption)) : "", table(grid)].filter(Boolean);
  }

  function inlineChildren(node: XmlNode): string {
    return node.children.map((item) => (typeof item === "string" ? cleanText(item) : isSkipped(item) ? "" : inline(item))).join("");
  }

  function inline(node: XmlNode): string {
    switch (node.name) {
      case "br":
        return LINE_BREAK;
      case "em":
      case "i":
        return em(inlineChildren(node));
      case "strong":
      case "b":
        return strong(inlineChildren(node));
      case "code":
      case "kbd":
      case "samp":
      case "tt":
        return code(cleanText(textOf(node)));
      case "sup":
      case "sub":
        return script(cleanText(textOf(node)).replace(/\s+/g, " "), node.name);
      case "math": {
        const source = descendants(node, "annotation").find((item) => /tex/i.test(item.attrs.encoding ?? ""));
        return source ? tex(cleanText(textOf(source))) : cleanText(formulaText(node));
      }
      default:
        // A footnote number must not run into the word or number before it.
        if (/\bnoteref\b/.test(node.attrs["epub:type"] ?? node.attrs.role ?? "")) return script(cleanText(textOf(node)), "sup");
        return isBlock(node) ? LINE_BREAK + inlineChildren(node) + LINE_BREAK : inlineChildren(node);
    }
  }

  return blocks(root, 0);
}

function integer(text: string | undefined): number | undefined {
  const value = Number.parseInt(text ?? "", 10);
  return Number.isNaN(value) ? undefined : value;
}

const isSkipped = (node: XmlNode): boolean =>
  SKIPPED.has(node.name) || "hidden" in node.attrs || /\b(?:doc-)?pagebreak\b/.test(`${node.attrs["epub:type"] ?? ""} ${node.attrs.role ?? ""}`);

const preformatted = (node: XmlNode): string =>
  node.children.map((item) => (typeof item === "string" ? item : item.name === "br" ? "\n" : isSkipped(item) ? "" : preformatted(item))).join("");
