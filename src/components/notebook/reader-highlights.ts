import type { HighlightRecord } from "@/lib/db/types";

const MARK = "mark[data-highlight]";

/** The chunk a DOM selection starts in, from the reading view's section ids. */
export function selectedChunkId(selection: Selection | null): string | undefined {
  if (!selection || selection.rangeCount === 0) return undefined;
  const start = selection.getRangeAt(0).startContainer;
  const element = start instanceof Element ? start : start.parentElement;
  return element?.closest("[data-reader-chunk]")?.id.replace(/^chunk-/, "") || undefined;
}

/**
 * Wraps the stored quotes of `root`'s chunks in <mark>. Matching ignores white
 * space, because a selection and the rendered text nodes disagree about line
 * breaks. A quote that is no longer found is simply left unmarked. Only the
 * markdown containers are touched: their DOM is not reconciled by React.
 */
export function applyHighlights(root: HTMLElement, highlights: readonly HighlightRecord[]): void {
  for (const mark of root.querySelectorAll(MARK)) {
    const parent = mark.parentNode!;
    mark.replaceWith(...mark.childNodes);
    parent.normalize();
  }
  for (const highlight of highlights) {
    if (!highlight.chunkId) continue;
    const section = root.querySelector(`[id="chunk-${highlight.chunkId}"]`);
    if (section) markQuote(section, highlight.text.replace(/\s+/g, ""));
  }
}

function markQuote(section: Element, needle: string): void {
  if (!needle) return;
  let flat = "";
  const origin: { node: Text; offset: number }[] = [];
  for (const container of section.querySelectorAll(".markdown-preview")) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      for (let offset = 0; offset < node.data.length; offset += 1) {
        const char = node.data[offset]!;
        if (/\s/.test(char)) continue;
        flat += char;
        origin.push({ node, offset });
      }
    }
  }
  const from = flat.indexOf(needle);
  if (from < 0) return;
  const spans = new Map<Text, { start: number; end: number }>();
  for (const { node, offset } of origin.slice(from, from + needle.length)) {
    const span = spans.get(node);
    if (span) span.end = offset + 1;
    else spans.set(node, { start: offset, end: offset + 1 });
  }
  const touched = [...spans];
  for (const [i, [node, span]] of touched.entries()) {
    // Inside the quote only white space separates two nodes' matches, so the
    // spaces at a node boundary belong to the mark too.
    const start = i === 0 ? span.start : 0;
    const end = i === touched.length - 1 ? span.end : node.data.length;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const mark = document.createElement("mark");
    mark.dataset.highlight = "";
    mark.className = "rounded-[3px] bg-accent-soft/60 text-inherit";
    range.surroundContents(mark);
  }
}
