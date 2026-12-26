import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import type { ChunkRecord } from "@/lib/db/types";
import { useSelection } from "@/stores/selection";
import { ReaderSelectionToolbar } from "./ReaderSelectionToolbar";

const toast = vi.fn();
vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock("@/i18n/IntlProvider", () => {
  const pick = (_tr: string, en: string) => en;
  return { useLocalePick: () => pick };
});
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/flashcards/FlashcardEditModal", () => ({
  FlashcardEditModal: ({ createIn }: { createIn: { answer: string } }) => <output>{createIn.answer}</output>,
}));

const chunk = (id: string, page: number, text: string): ChunkRecord => ({
  id, sourceId: "s", workspaceId: "w", index: page, page, text, tokenCount: 1, createdAt: 1,
});

/** Two pages of 100 by 200, one text run per line; every run is 10 high. */
const PAGES = [["Light bends when it en-", "ters glass."], ["Figure 1", "Light is a wave."]];

function rect(x: number, y: number, width: number, height: number) {
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect;
}

function openPdf() {
  document.body.insertAdjacentHTML("afterbegin", `<div data-pdf-scroll>${PAGES.map((lines, i) =>
    `<div data-page-number="${i + 1}" data-rotation="0"><div class="textLayer">${lines.map((line) => `<span>${line}</span><br>`).join("")}</div></div>`,
  ).join("")}</div>`);
  for (const [i, page] of document.querySelectorAll<HTMLElement>("[data-page-number]").entries()) {
    page.getBoundingClientRect = () => rect(0, i * 200, 100, 200);
  }
  // jsdom has no layout: a run is as wide as its text and sits on its own line.
  Range.prototype.getClientRects = function getClientRects() {
    const page = this.startContainer.parentElement!.closest<HTMLElement>("[data-page-number]")!;
    const line = [...page.querySelectorAll("span")].indexOf(this.startContainer.parentElement as HTMLSpanElement);
    const y = page.getBoundingClientRect().y + 20 + line * 20;
    return [rect(this.startOffset, y, this.endOffset - this.startOffset, 10)] as unknown as DOMRectList;
  };
}

/** Selects from `[page, line, offset]` to `[page, line, offset]`. */
function select(from: [number, number, number], to: [number, number, number]) {
  const at = ([page, line, offset]: [number, number, number]) => {
    const spans = document.querySelectorAll("[data-page-number]")[page]!.querySelectorAll("span");
    return [spans[line]!.firstChild!, offset] as const;
  };
  window.getSelection()!.setBaseAndExtent(...at(from), ...at(to));
  const lines = PAGES.flat().slice(from[0] * 2 + from[1], to[0] * 2 + to[1] + 1);
  lines[lines.length - 1] = lines.at(-1)!.slice(0, to[2]);
  lines[0] = lines[0]!.slice(from[2]);
  act(() => useSelection.getState().setSelection({ text: lines.join("\n"), x: 50, y: 50, surface: "pdf" }));
}

const onAsk = vi.fn();
const chunks = [chunk("c1", 1, "Light bends when it en-\nters glass."), chunk("c2", 2, "Light is a wave.")];

function show() {
  render(<ReaderSelectionToolbar workspaceId="w" sourceId="s" sourceTitle="Optics" chunks={chunks} onAsk={onAsk} />);
  return userEvent.setup();
}

beforeEach(async () => {
  vi.clearAllMocks();
  await db.delete();
  await db.open();
  openPdf();
});

afterEach(async () => {
  cleanup();
  act(() => useSelection.getState().setSelection(null));
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
  delete (Range.prototype as Partial<Range>).getClientRects;
  await db.delete();
});

describe("selection toolbar on the original PDF", () => {
  it("stores where the highlight is and the chunk it belongs to", async () => {
    const user = show();
    select([0, 0, 12], [0, 1, 4]);
    await user.click(screen.getByRole("button", { name: "highlight" }));
    await waitFor(async () => expect(await db.highlights.toArray()).toMatchObject([{
      text: "when it enters",
      chunkId: "c1",
      spanStart: 12,
      spanEnd: 28,
      pdfRects: [
        { page: 1, x: 0.12, y: 0.1, width: 0.11, height: 0.05 },
        { page: 1, x: 0, y: 0.2, width: 0.04, height: 0.05 },
      ],
    }]));
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });

  it("keeps a selection over two pages together", async () => {
    const user = show();
    select([0, 1, 5], [1, 1, 5]);
    await user.click(screen.getByRole("button", { name: "highlight" }));
    await waitFor(async () => expect((await db.highlights.toArray())[0]?.pdfRects?.map((r) => r.page)).toEqual([1, 2, 2]));
  });

  it("stores no chunk when the text is not in one", async () => {
    const user = show();
    select([1, 0, 0], [1, 0, 8]);
    await user.click(screen.getByRole("button", { name: "highlight" }));
    await waitFor(async () => expect(await db.highlights.count()).toBe(1));
    const [stored] = await db.highlights.toArray();
    expect(stored).toMatchObject({ text: "Figure 1", spanStart: 0, spanEnd: 0, pdfRects: [{ page: 2 }] });
    expect(stored?.chunkId).toBeUndefined();
  });

  it("reports a highlight that has no text on a page", async () => {
    const user = show();
    select([0, 0, 0], [0, 0, 5]);
    window.getSelection()!.removeAllRanges();
    await user.click(screen.getByRole("button", { name: "highlight" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" })));
    expect(await db.highlights.count()).toBe(0);
  });

  it("puts running text in the note and the card", async () => {
    const user = show();
    select([0, 0, 0], [0, 1, 11]);
    await user.click(screen.getByRole("button", { name: "not" }));
    await waitFor(async () => expect((await db.notes.toArray())[0]?.content).toContain("> Light bends when it enters glass.\n"));
    select([0, 0, 0], [0, 1, 11]);
    await user.click(screen.getByRole("button", { name: "karta_ekle" }));
    expect(screen.getByRole("status")).toHaveTextContent("Light bends when it enters glass.");
  });

  it("asks with the keyboard shortcut", async () => {
    const user = show();
    select([1, 1, 0], [1, 1, 5]);
    await user.keyboard("{Control>}{Shift>}A{/Shift}{/Control}");
    expect(onAsk).toHaveBeenCalledWith("Light");
  });
});
