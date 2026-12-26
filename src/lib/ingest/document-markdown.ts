// Turns text taken from slides and e-books into Markdown that renders as that
// same text. Everything here is source content, so characters that mean
// something in Markdown (or in the app's own extensions, such as `[[` and `$`)
// are escaped wherever they would otherwise change what the reader shows.

import type { XmlNode } from "./xml";
import { child, elements } from "./xml";

// Inline formatting travels through the converters as noncharacters, which never
// occur in real text, and becomes Markdown only once a whole paragraph is known.
const EM = "\uFDD0";
const EM_END = "\uFDD1";
const STRONG = "\uFDD2";
const STRONG_END = "\uFDD3";
const CODE = "\uFDD4";
const CODE_END = "\uFDD5";
const TEX = "\uFDD6";
const TEX_END = "\uFDD7";
export const LINE_BREAK = "\uFDD8";

/** Stands in for code and formulas, which start and end with punctuation. */
const PUNCTUATION = /[\p{P}\p{S}\uFDDE\uFDDF]/u;

/** Source text, freed from characters the converters use themselves or that only clutter search. */
export function cleanText(text: string): string {
  return text
    .replace(/[\uFDD0-\uFDDF\u00AD\uFEFF\u0000-\u0008\u000E-\u001F]/g, "")
    .replace(/[\u000B\u2028\u2029]/g, LINE_BREAK)
    .normalize("NFC");
}

const wrap = (open: string, text: string, close: string): string =>
  (text.trim() ? open + text + close : text);
export const em = (text: string): string => wrap(EM, text, EM_END);
export const strong = (text: string): string => wrap(STRONG, text, STRONG_END);
export const code = (text: string): string => wrap(CODE, text, CODE_END);
export const tex = (text: string): string =>
  (text.includes("$") || !text.trim() ? text : wrap(TEX, text, TEX_END));

/** One paragraph. `flat` keeps it on a single line, for headings, list items and table cells. */
export function paragraph(raw: string, { flat = false, plain = false }: { flat?: boolean; plain?: boolean } = {}): string {
  let text = raw.replace(/[\s\u00A0]+/g, " ").replace(/ ?\uFDD8[ \uFDD8]*/g, LINE_BREAK);
  if (plain) text = text.replace(/[\uFDD0-\uFDD3]/g, "");
  // Code and formulas are kept apart from the escaping that the rest needs.
  const kept: string[] = [];
  text = text.replace(/\uFDD4([^\uFDD5]*)\uFDD5|\uFDD6([^\uFDD7]*)\uFDD7/g, (_, source?: string, formula?: string) => {
    kept.push(source === undefined ? `$${stripMarks(formula ?? "").trim()}$` : codeSpan(stripMarks(source)));
    return `\uFDDE${kept.length - 1}\uFDDF`;
  });
  text = resolveMarks(escapeInline(text));
  // Spaces moved out of the marks may now sit next to others.
  text = text
    .replace(/ {2,}/g, " ")
    .replace(/ ?\uFDD8[ \uFDD8]*/g, LINE_BREAK)
    .replace(/^[ \uFDD8]+|[ \uFDD8]+$/g, "")
    .replace(/\uFDD8/g, flat ? " " : "  \n");
  return text
    .split("\n")
    .map(escapeLineStart)
    .join("\n")
    .replace(/\uFDDE(\d+)\uFDDF/g, (_, index: string) => kept[Number(index)] ?? "");
}

export const heading = (level: number, raw: string): string => {
  // Emphasis would end up in outlines and section names, so headings drop it.
  const text = paragraph(raw, { flat: true, plain: true });
  return text && `${"#".repeat(level)} ${text}`;
};

/** A heading as people and citations write it, without `#` and escapes. */
export const plainHeading = (line: string): string =>
  line.replace(/^#{1,6} /, "").replace(/\\([!-/:-@[-`{-~])/g, "$1");

export const quote = (text: string): string => text.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");

/** Hangs `text` on a list marker, its later lines indented to match. */
export const listItem = (marker: string, text: string): string =>
  `${marker} ${text.split("\n").map((line, index) => (index && line ? " ".repeat(marker.length + 1) + line : line)).join("\n")}`;

export function fence(text: string, language = ""): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const marks = "`".repeat(longest + 1);
  return `${marks}${/^[\w+#.-]{1,20}$/.test(language) ? language : ""}\n${text}\n${marks}`;
}

/** First row is the header; Markdown tables cannot do without one. */
export function table(rows: string[][]): string {
  const width = Math.max(0, ...rows.map((row) => row.length));
  if (!width || rows.every((row) => row.every((cell) => !cell))) return "";
  const line = (cells: string[]): string =>
    `| ${Array.from({ length: width }, (_, index) => (cells[index] ?? "").replaceAll("|", "\\|")).join(" | ")} |`;
  return [line(rows[0]!), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

const RAISED = "0123456789+-=()ni";
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ";
const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎";

/** `10` + `5` raised must not become `105`. */
export function script(text: string, kind: "sup" | "sub"): string {
  const value = text.trim().replaceAll("−", "-");
  if (!value) return "";
  const target = kind === "sup" ? SUPERSCRIPT : SUBSCRIPT;
  const mapped = [...value].map((letter) => target[RAISED.indexOf(letter)]);
  if (mapped.every((letter) => letter !== undefined)) return mapped.join("");
  // `1st`, `Mme`, and footnote marks such as `[3]` read fine on the line.
  if (kind === "sup" && (/^\p{L}{2,}$/u.test(value) || !/^[\p{L}\p{N}+-]/u.test(value))) return text;
  return (kind === "sup" ? "^" : "_") + group(value);
}

const group = (text: string): string => (/^[\p{L}\p{N}.]*$/u.test(text) ? text : `(${text})`);

/** Office math and MathML written on one line: `(a+b)/2`, `√(x)`, `x²`. */
export function formulaText(node: XmlNode): string {
  const part = (name: string, index: number): string => {
    const found = child(node, name) ?? (node.name.startsWith("m") ? elements(node)[index] : undefined);
    return found ? formulaText(found).trim() : "";
  };
  switch (node.name) {
    case "f":
    case "mfrac":
      return `${group(part("num", 0))}/${group(part("den", 1))}`;
    case "sSup":
    case "msup":
      return part("e", 0) + script(part("sup", 1), "sup");
    case "sSub":
    case "msub":
      return part("e", 0) + script(part("sub", 1), "sub");
    case "sSubSup":
    case "msubsup":
    case "munderover":
      return part("e", 0) + script(part("sub", 1), "sub") + script(part("sup", 2), "sup");
    case "nary": {
      const symbol = child(child(node, "naryPr"), "chr")?.attrs["m:val"] ?? "∫";
      return `${symbol}${script(part("sub", 0), "sub")}${script(part("sup", 1), "sup")} ${part("e", 2)}`;
    }
    case "rad":
    case "msqrt":
      return `√(${node.name === "rad" ? part("e", 0) : elements(node).map(formulaText).join("")})`;
    case "d":
      return `(${elements(node, "e").map(formulaText).join(", ")})`;
    case "annotation":
    case "annotation-xml":
      return "";
    case "mr":
    case "mtr":
      return `${elements(node).map(formulaText).filter(Boolean).join(", ")}; `;
    default:
      return node.name.endsWith("Pr")
        ? ""
        : node.children.map((item) => (typeof item === "string" ? cleanText(item).trim() : formulaText(item))).join("");
  }
}

const stripMarks = (text: string): string => text.replace(/\uFDD8/g, " ").replace(/[\uFDD0-\uFDDF]/g, "");

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const marks = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(text) ? " " : "";
  return marks + pad + text.trim() + pad + marks;
}

function escapeInline(text: string): string {
  const escaped = text
    .replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\")
    .replace(/`/g, "\\`")
    // A lone `2 * 3` or `snake_case` is no emphasis and stays readable for the model.
    .replace(/(?<! )\*|\*(?! |$)/g, "\\*")
    .replace(/(?<=[\p{L}\p{N}])_+(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])_+(?=[\p{L}\p{N}])/gu, (run) => run.replaceAll("_", "\\_"))
    // Links, images, footnotes, wikilinks and citations; `[1]` stays as it is.
    .replace(/\[(?=[[^§!]|[^\]]{0,300}\][(:[])/g, "\\[")
    // The few HTML tags the renderer honours.
    .replace(/<(?=\/?(?:span|mark|font|center|sup|sub|u|p)\b)/gi, "\\<");
  // These only mean something in pairs, so `$5` or one `==` is left alone.
  return ["$", "==", "~~", "%%"].reduce(
    (out, mark) => (out.split(mark).length > 2 ? out.replaceAll(mark, () => `\\${mark}`) : out),
    escaped,
  );
}

// A typed `- ` or `1.` is left alone: it was meant as a list.
const escapeLineStart = (line: string): string =>
  line.replace(/^(?=#{1,6}(?: |$)|>|\+ |~~~|(?:[-=_] ?)+$)/, "\\");

/** Writes the emphasis marks, but only where CommonMark would read them as such. */
function resolveMarks(text: string): string {
  let out = text;
  for (let before = ""; before !== out;) {
    before = out;
    out = out
      .replace(/\uFDD1([ \uFDD8]*)\uFDD0|\uFDD3([ \uFDD8]*)\uFDD2/g, (_, a?: string, b?: string) => a ?? b ?? "")
      .replace(/\uFDD0([ \uFDD8]*)\uFDD1|\uFDD2([ \uFDD8]*)\uFDD3/g, (_, a?: string, b?: string) => a ?? b ?? "")
      .replace(/([\uFDD0\uFDD2]+)([ \uFDD8]+)/g, "$2$1")
      .replace(/([ \uFDD8]+)([\uFDD1\uFDD3]+)/g, "$2$1");
  }
  const chars = [...out];
  const result = [...chars];
  const isMark = (char: string | undefined): boolean => char !== undefined && char >= EM && char <= STRONG_END;
  const neighbour = (at: number, step: number): string => {
    let i = at + step;
    while (isMark(chars[i])) i += step;
    const char = chars[i];
    return char === undefined || char === LINE_BREAK ? " " : char;
  };
  const fits = (inner: string, outer: string): boolean =>
    inner !== " " && (!PUNCTUATION.test(inner) || outer === " " || PUNCTUATION.test(outer));
  const open: number[] = [];
  chars.forEach((char, at) => {
    if (char === EM || char === STRONG) {
      open.push(at);
      return;
    }
    if (char !== EM_END && char !== STRONG_END) return;
    const start = open.pop();
    if (start === undefined) return;
    const marks = char === EM_END ? "*" : "**";
    const valid = fits(neighbour(start, 1), neighbour(start, -1)) && fits(neighbour(at, -1), neighbour(at, 1));
    result[start] = valid ? marks : "";
    result[at] = valid ? marks : "";
  });
  return result.map((char) => (isMark(char) ? "" : char)).join("");
}
