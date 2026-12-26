import { afterEach, describe, expect, it } from "vitest";
import type { ChunkRecord, HighlightRecord } from "@/lib/db/types";
import { applyHighlights, selectedChunkSpan } from "./reader-highlights";

const chunk = (id: string, text: string): ChunkRecord => ({
  id, sourceId: "s", workspaceId: "w", index: 0, text, tokenCount: 1, createdAt: 1,
});

/** `html` is what the reading view renders for the chunk. */
function open(...sections: { chunk: ChunkRecord; html: string }[]) {
  document.body.innerHTML = `<article>${sections
    .map(({ chunk: { id }, html }) => `<section id="chunk-${id}" data-reader-chunk="0"><div class="markdown-preview">${html}</div></section>`)
    .join("")}</article>`;
  return { root: document.querySelector("article")!, chunks: sections.map((s) => s.chunk) };
}

function highlight(patch: Partial<HighlightRecord>): HighlightRecord {
  return {
    id: "h", sourceId: "s", workspaceId: "w", chunkId: "a", text: "", color: "red",
    spanStart: 0, spanEnd: 0, createdAt: 1, updatedAt: 1, ...patch,
  };
}

const marks = () => [...document.querySelectorAll("mark[data-highlight]")];
const markedText = () => marks().map((m) => m.textContent).join("");

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

describe("applyHighlights", () => {
  const rules = "The first rule limits energy.\n\nThe **second** rule limits entropy.";
  const rulesHtml = "<p>The first rule limits energy.</p>\n<p>The <strong>second</strong> rule limits entropy.</p>";

  it("marks the repeated word that was selected", () => {
    const { root, chunks } = open({ chunk: chunk("a", rules), html: rulesHtml });
    applyHighlights(root, [highlight({ text: "limits", spanStart: rules.lastIndexOf("limits") })], chunks);
    expect(marks()).toHaveLength(1);
    expect(marks()[0]!.nextSibling?.textContent).toBe(" entropy.");
  });

  it("marks a quote over inline markup and can be applied again", () => {
    const { root, chunks } = open({ chunk: chunk("a", rules), html: rulesHtml });
    const items = [highlight({ text: "The second rule" })];
    applyHighlights(root, items, chunks);
    applyHighlights(root, items, chunks);
    expect(markedText()).toBe("The second rule");
    applyHighlights(root, [], chunks);
    expect(marks()).toEqual([]);
    expect(root.textContent).toContain("The second rule limits entropy.");
  });

  it("finds PDF text whose line-end hyphens were joined", () => {
    const { root, chunks } = open({ chunk: chunk("a", "A closed sys-\ntem."), html: "<p>A closed sys-\ntem.</p>" });
    applyHighlights(root, [highlight({ text: "closed system" })], chunks);
    expect(markedText()).toBe("closed sys-\ntem");
  });

  it("marks PDF text that includes a list number", () => {
    const text = "Intro.\n1. First step";
    const { root, chunks } = open({ chunk: chunk("a", text), html: "<p>Intro.</p><ol><li>First step</li></ol>" });
    applyHighlights(root, [highlight({ text: "Intro. 1. First step", spanEnd: text.length })], chunks);
    expect(markedText()).toBe("Intro.First step");
  });

  it("continues into the next chunk without marking repeated lines", () => {
    const { root, chunks } = open(
      { chunk: chunk("a", "Start of it.\nShared line"), html: "<p>Start of it.\nShared line</p>" },
      { chunk: chunk("b", "Shared line\nand its end. More."), html: "<p>Shared line\nand its end. More.</p>" },
    );
    applyHighlights(root, [highlight({ text: "of it. Shared line and its end.", spanStart: 6 })], chunks);
    expect(marks().map((m) => m.textContent)).toEqual(["of it.\nShared line", "\nand its end."]);
  });

  it("leaves a PDF highlight out when its place is not clear", () => {
    const text = "Note. Note.";
    const { root, chunks } = open({ chunk: chunk("a", text), html: `<p>${text}</p>` });
    const pdfRects = [{ page: 1, x: 0, y: 0, width: 1, height: 1 }];
    applyHighlights(root, [highlight({ text: "Not here", pdfRects }), highlight({ chunkId: undefined, text: "Note", pdfRects })], chunks);
    expect(marks()).toEqual([]);
  });
});

describe("selectedChunkSpan", () => {
  it("stores the selected occurrence of a repeated word", () => {
    const text = "Limits are *set*. Limits are kept.";
    const { chunks } = open({ chunk: chunk("a", text), html: "<p>Limits are <em>set</em>. Limits are kept.</p>" });
    const node = document.querySelector("p")!.lastChild!;
    window.getSelection()!.setBaseAndExtent(node, 2, node, 8);
    const spanStart = text.lastIndexOf("Limits");
    expect(selectedChunkSpan(window.getSelection(), chunks)).toEqual({ chunkId: "a", spanStart, spanEnd: spanStart + 6 });
  });

  it("gives no span for text outside the chunks", () => {
    const { chunks } = open({ chunk: chunk("a", "Text"), html: "<p>Text</p>" });
    expect(selectedChunkSpan(window.getSelection(), chunks)).toBeNull();
  });
});
