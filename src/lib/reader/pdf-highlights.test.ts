import { describe, expect, it } from "vitest";
import type { ChunkRecord, HighlightRecord } from "@/lib/db/types";
import { planPdfHighlights, rotateBox, toPageBoxes, type Box } from "./pdf-highlights";

const box: Box = { x: 0.1, y: 0.2, width: 0.3, height: 0.05 };

function near(actual: Box, expected: Box) {
  for (const key of ["x", "y", "width", "height"] as const) expect(actual[key]).toBeCloseTo(expected[key], 4);
}

describe("rotateBox", () => {
  it("turns a box clockwise", () => {
    near(rotateBox(box, 90), { x: 0.75, y: 0.1, width: 0.05, height: 0.3 });
    near(rotateBox(box, 180), { x: 0.6, y: 0.75, width: 0.3, height: 0.05 });
    near(rotateBox(box, 270), { x: 0.2, y: 0.6, width: 0.05, height: 0.3 });
  });

  it.each([0, 90, 180, 270])("is undone by the opposite turn (%i)", (rotation) => {
    near(rotateBox(rotateBox(box, rotation), -rotation), box);
  });
});

describe("toPageBoxes", () => {
  /** Client rectangles as the browser reports them for a page shown at this zoom and rotation. */
  function shown(boxes: Box[], scale: number, rotation: number) {
    const turned = rotation === 90 || rotation === 270;
    const page = { x: 40, y: -300, width: (turned ? 800 : 600) * scale, height: (turned ? 600 : 800) * scale };
    const rects = boxes.map((item) => {
      const turnedBox = rotateBox(item, rotation);
      return {
        x: page.x + turnedBox.x * page.width,
        y: page.y + turnedBox.y * page.height,
        width: turnedBox.width * page.width,
        height: turnedBox.height * page.height,
      };
    });
    return toPageBoxes(rects, page, rotation);
  }

  it.each([[1, 0], [2.5, 0], [0.5, 90], [1.4, 180], [1.4, 270]])(
    "stores the same fractions at zoom %f and rotation %i",
    (scale, rotation) => {
      const [stored, ...rest] = shown([box], scale, rotation);
      near(stored!, box);
      expect(rest).toEqual([]);
    },
  );

  it.each([0, 90, 180, 270])("joins the words of a line but not lines or columns at rotation %i", (rotation) => {
    const stored = shown([
      { x: 0.1, y: 0.1, width: 0.1, height: 0.02 },
      { x: 0.21, y: 0.1, width: 0.1, height: 0.02 },
      { x: 0.1, y: 0.13, width: 0.2, height: 0.02 },
      { x: 0.6, y: 0.13, width: 0.2, height: 0.02 },
    ], 1.4, rotation);
    expect(stored).toHaveLength(3);
    near(stored[0]!, { x: 0.1, y: 0.1, width: 0.21, height: 0.02 });
  });

  it("drops empty and off-page rectangles and cuts the rest at the page edge", () => {
    const stored = shown([
      { x: 0.2, y: 0.2, width: 0, height: 0.02 },
      { x: 1.2, y: 0.2, width: 0.1, height: 0.02 },
      { x: 0.9, y: 0.5, width: 0.3, height: 0.02 },
    ], 1, 0);
    expect(stored).toHaveLength(1);
    near(stored[0]!, { x: 0.9, y: 0.5, width: 0.1, height: 0.02 });
    expect(toPageBoxes([box], { x: 0, y: 0, width: 0, height: 0 }, 0)).toEqual([]);
  });
});

describe("planPdfHighlights", () => {
  const chunk: ChunkRecord = {
    id: "c", sourceId: "s", workspaceId: "w", index: 0, page: 3, text: "Light bends when it enters glass.",
    tokenCount: 8, createdAt: 1,
  };
  const highlight: HighlightRecord = {
    id: "h", sourceId: "s", workspaceId: "w", chunkId: "c", text: "enters glass", color: "red",
    spanStart: 20, spanEnd: 32, createdAt: 1, updatedAt: 1,
  };

  it("draws a PDF highlight at its own place even when it has no chunk", () => {
    const rects = [{ page: 2, ...box }, { page: 4, ...box }];
    expect(planPdfHighlights([{ ...highlight, chunkId: undefined, pdfRects: rects }], [chunk])).toEqual([
      { id: "h", color: "red", rects, fromPage: 2, toPage: 4 },
    ]);
  });

  it("looks a reading highlight up on the pages of its chunk", () => {
    expect(planPdfHighlights([highlight], [chunk])).toMatchObject([
      { id: "h", fromPage: 3, toPage: Infinity, quote: { needle: "entersglass", after: "." } },
    ]);
  });

  it("leaves out a reading highlight it cannot place", () => {
    expect(planPdfHighlights([highlight], [{ ...chunk, page: undefined }])).toEqual([]);
    expect(planPdfHighlights([{ ...highlight, chunkId: "gone" }], [chunk])).toEqual([]);
  });
});
