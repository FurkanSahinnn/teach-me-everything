import { charEnd, foldText } from "./quote-match";

/** Folded text of a DOM subtree and the text node each character came from. */
export type FoldedDom = { flat: string; origin: { node: Text; offset: number }[] };

export type TextSpan = { node: Text; start: number; end: number };

export function foldDom(roots: Iterable<Node>): FoldedDom {
  let flat = "";
  const origin: FoldedDom["origin"] = [];
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const folded = foldText(node.data);
      flat += folded.flat;
      for (const offset of folded.origin) origin.push({ node, offset });
    }
  }
  return { flat, origin };
}

/**
 * The folded range as one span per text node, in document order. Between two
 * spans only spaces and hyphens were left out by folding, so they are included.
 */
export function textSpans({ origin }: FoldedDom, from: number, to: number): TextSpan[] {
  const byNode = new Map<Text, TextSpan>();
  for (const { node, offset } of origin.slice(from, to)) {
    const end = charEnd(node.data, offset);
    const span = byNode.get(node);
    if (span) span.end = end;
    else byNode.set(node, { node, start: offset, end });
  }
  const spans = [...byNode.values()];
  for (const [i, span] of spans.entries()) {
    const { data } = span.node;
    if (i > 0) while (span.start > 0 && foldText(data[span.start - 1]!).flat === "") span.start -= 1;
    if (i < spans.length - 1) while (span.end < data.length && foldText(data[span.end]!).flat === "") span.end += 1;
  }
  return spans;
}

/** The part of the folded text a DOM range covers, or null if it covers none. */
export function foldedRange({ origin }: FoldedDom, range: Range): { from: number; to: number } | null {
  let from = -1;
  let to = -1;
  let checked: Text | undefined;
  let start = 0;
  let end = 0;
  for (const [i, { node, offset }] of origin.entries()) {
    if (node !== checked) {
      checked = node;
      const inside = range.intersectsNode(node);
      start = node === range.startContainer ? range.startOffset : 0;
      end = !inside ? 0 : node === range.endContainer ? range.endOffset : node.length;
    }
    if (offset < start || offset >= end) continue;
    if (from < 0) from = i;
    to = i + 1;
  }
  return from < 0 ? null : { from, to };
}
