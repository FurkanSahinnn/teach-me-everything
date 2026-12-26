import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import type { PdfHighlightItem } from "@/lib/reader/pdf-highlights";
import { PdfHighlightLayer } from "./PdfHighlightLayer";
import { PdfHighlightMenu } from "./PdfHighlightMenu";

const toast = vi.fn();
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));

const resized = new Set<() => void>();
class FakeResizeObserver {
  constructor(private callback: () => void) {}
  observe() { resized.add(this.callback); }
  unobserve() {}
  disconnect() { resized.delete(this.callback); }
}
vi.stubGlobal("ResizeObserver", FakeResizeObserver);

function rect(x: number, y: number, width: number, height: number) {
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect;
}

let page: HTMLElement;
let shownWidth = 100;

beforeEach(async () => {
  shownWidth = 100;
  resized.clear();
  document.body.innerHTML = '<div data-page-number="1"><div class="textLayer"><span>Light bends in glass.</span></div></div>';
  page = document.querySelector<HTMLElement>("[data-page-number]")!;
  page.getBoundingClientRect = () => rect(0, 0, 100, 200);
  Object.defineProperty(page, "clientWidth", { get: () => shownWidth });
  Range.prototype.getClientRects = function getClientRects() {
    return [rect(this.startOffset, 20, this.endOffset - this.startOffset, 10)] as unknown as DOMRectList;
  };
  await db.delete();
  await db.open();
});

afterEach(async () => {
  cleanup();
  document.body.innerHTML = "";
  delete (Range.prototype as Partial<Range>).getClientRects;
  await db.delete();
});

function layer(items: PdfHighlightItem[], rotation = 0) {
  const pageRef: RefObject<HTMLElement> = { current: page };
  return (
    <PdfHighlightLayer
      pageNumber={1}
      rotation={rotation}
      items={items}
      pageRef={pageRef}
      textLayer={page.querySelector<HTMLElement>(".textLayer")}
    />
  );
}

const drawn = () => [...document.querySelectorAll<HTMLElement>("[data-pdf-highlight] > div")].map(
  ({ style }) => [style.left, style.top, style.width, style.height],
);

const own: PdfHighlightItem = {
  id: "own", color: "var(--color-accent)", fromPage: 1, toPage: 2,
  rects: [{ page: 1, x: 0.1, y: 0.2, width: 0.3, height: 0.05 }, { page: 2, x: 0, y: 0, width: 1, height: 0.05 }],
};
const quoted: PdfHighlightItem = {
  id: "quoted", color: "red", fromPage: 1, toPage: 1, quote: { needle: "bends", before: "Light", after: "inglass." },
};

describe("PdfHighlightLayer", () => {
  it("draws the page's own rectangles, turned with the page", () => {
    const { rerender } = render(layer([own]));
    expect(drawn()).toEqual([["10%", "20%", "30%", "5%"]]);
    rerender(layer([own], 180));
    expect(drawn()[0]!.map(parseFloat)).toEqual([expect.closeTo(60), expect.closeTo(75), 30, 5]);
  });

  it("finds a reading highlight once the page has a size", () => {
    shownWidth = 0;
    render(layer([quoted]));
    act(() => { for (const callback of [...resized]) callback(); });
    expect(drawn()).toEqual([]);
    shownWidth = 100;
    act(() => { for (const callback of [...resized]) callback(); });
    expect(drawn()).toEqual([["6%", "10%", "5%", "5%"]]);
    expect(resized.size).toBe(0);
  });

  it("draws nothing for text that is not on the page", () => {
    render(layer([{ ...quoted, quote: { needle: "waves", before: "Light", after: "" } }]));
    act(() => { for (const callback of [...resized]) callback(); });
    expect(drawn()).toEqual([]);
  });
});

function Viewer() {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  return (
    <>
      <div ref={setRoot}>
        <div data-page-number="1">
          <p>Page text</p>
          <div data-pdf-highlight="h1"><div data-testid="mark" /></div>
        </div>
      </div>
      <PdfHighlightMenu scrollRoot={root} pick={(_tr, en) => en} />
    </>
  );
}

describe("PdfHighlightMenu", () => {
  const remove = () => screen.queryByRole("button", { name: "Remove highlight" });

  async function open() {
    await db.highlights.add({
      id: "h1", sourceId: "s", workspaceId: "w", text: "x", color: "red", spanStart: 0, spanEnd: 0, createdAt: 1, updatedAt: 1,
    });
    const user = userEvent.setup();
    render(<Viewer />);
    screen.getByTestId("mark").getBoundingClientRect = () => rect(10, 10, 50, 10);
    const click = (clientX: number) =>
      user.pointer({ keys: "[MouseLeft]", target: screen.getByText("Page text"), coords: { clientX, clientY: 15 } });
    return { user, click };
  }

  it("removes the highlight under the pointer", async () => {
    const { user, click } = await open();
    await click(200);
    expect(remove()).toBeNull();
    await click(20);
    await user.click(remove()!);
    await waitFor(async () => expect(await db.highlights.count()).toBe(0));
    expect(remove()).toBeNull();
  });

  it("closes with Escape and with a click elsewhere", async () => {
    const { user, click } = await open();
    await click(20);
    await user.keyboard("{Escape}");
    expect(remove()).toBeNull();
    await click(20);
    await click(200);
    expect(remove()).toBeNull();
    expect(await db.highlights.count()).toBe(1);
  });
});
