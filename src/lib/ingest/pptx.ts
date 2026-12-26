// Reads a PowerPoint file: slides in the order they are shown, each with its
// title, text, tables and speaker notes. Pure, so it runs in a worker and in tests.

import { DOCUMENT_LIMITS, openDocumentArchive, resolveArchivePath, type DocumentArchive } from "./document-archive";
import { DocumentError } from "./document-error";
import { chunkPages, type ChunkerOutput } from "./chunker";
import { cleanText, fence, formulaText, heading, LINE_BREAK, listItem, paragraph, plainHeading, quote, script, strong, table } from "./document-markdown";
import { child, descendants, elements, textOf, type XmlNode } from "./xml";

/** Words written into the text itself, in the interface language of the upload. */
export type SlideLabels = { slide: string; notes: string };

export type PptxResult = {
  /** Slides in the file, hidden and empty ones included, as PowerPoint counts them. */
  slideCount: number;
  chunks: ChunkerOutput;
};

type Paragraph = { text: string; plain: string; level: number; marker: "none" | "bullet" | "number"; startAt: number };
type Relations = Map<string, { type: string; path: string }>;

/** Repeated on every slide by the template; it is not part of the lecture. */
const FURNITURE = new Set(["sldNum", "dt", "ftr", "hdr"]);
const TITLES = new Set(["title", "ctrTitle"]);
const MONOSPACE = /mono(?!type)|courier|consolas|menlo|monaco|fira code|source code|inconsolata/i;

export function readPptx(
  bytes: Uint8Array,
  { labels, limits = DOCUMENT_LIMITS, onProgress }: {
    labels: SlideLabels;
    limits?: typeof DOCUMENT_LIMITS;
    onProgress?: ((fraction: number) => void) | undefined;
  },
): PptxResult {
  const archive = openDocumentArchive(bytes, limits);
  const main = [...relations(archive, "").values()].find((item) => item.type === "officeDocument")?.path ?? "ppt/presentation.xml";
  const presentation = child(archive.xml(main), "presentation");
  if (!presentation) throw new DocumentError("document_broken");

  const targets = relations(archive, main);
  const slides = elements(child(presentation, "sldIdLst") ?? presentation, "sldId");
  // The number PowerPoint prints; a deck may start at 0 or continue another one.
  const declared = Number(presentation.attrs.firstSlideNum ?? 1);
  const first = Number.isSafeInteger(declared) && declared >= 0 ? declared : 1;

  const written: { page: number; title: string; text: string }[] = [];
  let length = 0;
  let found = 0;
  slides.forEach((entry, index) => {
    onProgress?.(index / slides.length);
    const path = targets.get(relationId(entry) ?? "")?.path;
    const slide = path ? child(archive.xml(path), "sld") : undefined;
    if (!path || !slide) return;
    found += 1;
    // Hidden slides were left out of the lecture, but they keep their number.
    if (slide.attrs.show === "0" || slide.attrs.show === "false") return;
    const page = first + index;
    const text = slideMarkdown(archive, path, slide, `${labels.slide} ${page}`, labels.notes);
    length += text.length;
    if (length > limits.maxOutputChars) throw new DocumentError("document_too_large");
    if (text) written.push({ page, title: plainHeading(text.split("\n", 1)[0]!), text });
  });
  if (slides.length > 0 && found === 0) throw new DocumentError("document_broken");
  if (written.length === 0) throw new DocumentError("document_no_text");

  // A chunk never spans two slides, so its number is always the right one.
  // Citations name a section, and "Example" on five slides would always lead to
  // the first of them: a repeated title carries the slide number as well.
  const uses = new Map<string, number>();
  for (const { title } of written) uses.set(title, (uses.get(title) ?? 0) + 1);
  const chunks = written
    .flatMap(({ page, title, text }) => {
      const section = uses.get(title) === 1 ? title : `${title} (${labels.slide} ${page})`;
      return chunkPages({ pages: [{ page, text }], format: "markdown" })
        .map((chunk) => ({ ...chunk, section, headings: chunk.headings && [title] }));
    })
    .map((chunk, index) => ({ ...chunk, index }));
  return { slideCount: slides.length, chunks };
}

function slideMarkdown(archive: DocumentArchive, path: string, slide: XmlNode, fallbackTitle: string, notesLabel: string): string {
  const targets = relations(archive, path);
  const tree = child(child(slide, "cSld"), "spTree");
  let title = "";
  const blocks: string[] = [];

  const visit = (node: XmlNode): void => {
    for (const shape of elements(node)) {
      if (shape.name === "grpSp") visit(shape);
      else if (shape.name === "AlternateContent") {
        // The same content twice: for new versions, and simplified for old ones.
        const before = blocks.length;
        const choice = child(shape, "Choice");
        if (choice) visit(choice);
        const fallback = child(shape, "Fallback");
        if (blocks.length === before && fallback) visit(fallback);
      } else if (shape.name === "graphicFrame") {
        const data = child(child(shape, "graphic"), "graphicData");
        const grid = child(data, "tbl");
        const diagram = child(data, "relIds");
        if (grid) blocks.push(tableMarkdown(grid));
        else if (diagram) blocks.push(diagramMarkdown(archive, targets, diagram));
      } else if (shape.name === "sp") {
        const type = placeholder(shape)?.attrs.type ?? "";
        const body = child(shape, "txBody");
        if (!body || FURNITURE.has(type)) continue;
        if (!title && TITLES.has(type)) {
          title = heading(2, paragraphs(body, false).map((item) => item.text).join(" "));
          continue;
        }
        const holder = placeholder(shape);
        blocks.push(isCode(body)
          ? fence(paragraphs(body, false).map((item) => item.plain).join("\n").replace(/^\n+|\s+$/g, ""))
          : listMarkdown(paragraphs(body, holder !== undefined && (type === "" || type === "body" || type === "obj"))));
      }
    }
  };
  if (tree) visit(tree);

  const notesPath = [...targets.values()].find((item) => item.type === "notesSlide")?.path;
  const notes = notesPath ? notesMarkdown(archive.xml(notesPath), notesLabel) : "";
  const body = [...blocks, notes].filter(Boolean);
  if (!title && body.length === 0) return "";
  // Without a heading the text would be filed under the previous slide's title.
  return [title || `## ${fallbackTitle}`, ...body].join("\n\n");
}

function notesMarkdown(root: XmlNode | undefined, label: string): string {
  const texts = (root ? descendants(root, "sp") : [])
    .filter((shape) => placeholder(shape)?.attrs.type === "body")
    .flatMap((shape) => paragraphs(child(shape, "txBody"), false))
    .map((item) => paragraph(item.text))
    .filter(Boolean);
  return texts.length ? quote([`${paragraph(strong(`${label}:`))} ${texts[0]}`, ...texts.slice(1)].join("\n\n")) : "";
}

/** The text of SmartArt lives in a part of its own. */
function diagramMarkdown(archive: DocumentArchive, targets: Relations, node: XmlNode): string {
  const id = Object.entries(node.attrs).find(([name]) => name.endsWith(":dm"))?.[1];
  const path = targets.get(id ?? "")?.path;
  const root = path ? archive.xml(path) : undefined;
  return (root ? descendants(root, "pt") : [])
    .map((point) => paragraph(paragraphs(child(point, "t"), false).map((item) => item.text).join(" "), { flat: true }))
    .filter(Boolean)
    .map((text) => listItem("-", text))
    .join("\n");
}

function tableMarkdown(grid: XmlNode): string {
  return table(elements(grid, "tr").map((row) => elements(row, "tc").map((cell) =>
    paragraph(paragraphs(child(cell, "txBody"), false).map((item) => item.text).join(LINE_BREAK), { flat: true }))));
}

function paragraphs(body: XmlNode | undefined, bulleted: boolean): Paragraph[] {
  const nodes = body ? elements(body, "p") : [];
  // Bullets inherited from the template are not visible here, so they are
  // assumed where templates have them. A lone sentence is prose either way.
  const several = nodes.filter((node) => runs(node).trim()).length > 1;
  return nodes.map((node): Paragraph => {
    const props = child(node, "pPr");
    const level = Math.min(8, Math.max(0, Number(props?.attrs.lvl) || 0));
    const numbering = child(props, "buAutoNum");
    const bullet = child(props, "buChar") ?? child(props, "buBlip");
    const inherited = several && !child(props, "buNone") && (bulleted || level > 0);
    return {
      text: runs(node),
      plain: runs(node, true),
      level,
      marker: numbering ? "number" : bullet || inherited ? "bullet" : "none",
      startAt: Number(numbering?.attrs.startAt) || 1,
    };
  });
}

function runs(node: XmlNode, plain = false): string {
  return elements(node).map((item) => {
    switch (item.name) {
      case "br":
        return plain ? "\n" : LINE_BREAK;
      case "fld":
        return /^(?:slidenum|datetime)/.test(item.attrs.type ?? "") ? "" : cleanText(runText(item));
      case "r": {
        const text = cleanText(runText(item));
        const baseline = Number(child(item, "rPr")?.attrs.baseline) || 0;
        return plain || !baseline ? text : script(text, baseline > 0 ? "sup" : "sub");
      }
      case "m":
      case "oMath":
      case "oMathPara":
        return formulaText(item);
      case "AlternateContent":
        return runs(child(item, "Choice") ?? child(item, "Fallback") ?? item, plain);
      default:
        return "";
    }
  }).join("");
}

const runText = (node: XmlNode): string => elements(node, "t").map(textOf).join("");

function isCode(body: XmlNode): boolean {
  const written = elements(body, "p").flatMap((node) => elements(node, "r")).filter((run) => runText(run).trim());
  return written.length > 0 && written.every((run) => MONOSPACE.test(child(child(run, "rPr"), "latin")?.attrs.typeface ?? ""));
}

function listMarkdown(items: Paragraph[]): string {
  let out = "";
  let previous: Paragraph | undefined;
  /** Open list levels; slides may start deep or skip levels, Markdown lists cannot. */
  let open: { level: number; count: number }[] = [];
  for (const item of items) {
    const listed = item.marker !== "none";
    const text = paragraph(item.text, { flat: listed });
    if (!text) continue;
    if (!listed) {
      open = [];
      out += `${out ? "\n\n" : ""}${text}`;
    } else {
      while (open.length > 1 && open[open.length - 1]!.level > item.level) open.pop();
      let current = open[open.length - 1];
      if (!current || current.level < item.level) {
        current = { level: item.level, count: 0 };
        open.push(current);
      }
      const number = item.startAt + current.count;
      current.count = item.marker === "number" ? current.count + 1 : 0;
      const line = listItem(item.marker === "number" ? `${number}.` : "-", text);
      const gap = !out ? "" : previous && previous.marker !== "none" ? "\n" : "\n\n";
      // Four spaces nest under both `- ` and `1. `.
      out += gap + "    ".repeat(open.length - 1) + line;
    }
    previous = item;
  }
  return out;
}

const placeholder = (shape: XmlNode): XmlNode | undefined =>
  child(elements(shape).flatMap((node) => (node.name.startsWith("nv") ? elements(node, "nvPr") : []))[0], "ph");

/** `r:id`, whatever prefix the file uses; the plain `id` next to it is something else. */
const relationId = (node: XmlNode): string | undefined =>
  Object.entries(node.attrs).find(([name]) => name.endsWith(":id"))?.[1];

function relations(archive: DocumentArchive, part: string): Relations {
  const slash = part.lastIndexOf("/") + 1;
  const list = child(archive.xml(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`), "Relationships");
  return new Map((list ? elements(list, "Relationship") : [])
    .filter((item) => item.attrs.TargetMode !== "External")
    .map((item) => [item.attrs.Id ?? "", {
      type: (item.attrs.Type ?? "").replace(/^.*\//, ""),
      path: resolveArchivePath(part, item.attrs.Target ?? ""),
    }]));
}
