// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Decoration, EditorView } from "@codemirror/view";
import type { DecoSpec } from "./types";
import { fetchImageUrl } from "@/lib/markdown/fetch-image";
import { buildInlineBlockDecorations, frontmatterEndLine, parseImageAlt, scanFootnotes, scanImages } from "./inline-blocks";

vi.mock("@/lib/markdown/fetch-image", () => ({ fetchImageUrl: vi.fn() }));

describe("parseImageAlt", () => {
  it("reads Obsidian width syntax", () => {
    expect(parseImageAlt("cat|300")).toEqual({ alt: "cat", width: 300, height: null });
    expect(parseImageAlt("cat|300x200")).toEqual({ alt: "cat", width: 300, height: 200 });
    expect(parseImageAlt("plain")).toEqual({ alt: "plain", width: null, height: null });
  });
});

describe("scanImages", () => {
  it("accepts http(s) and data:image only", () => {
    expect(scanImages("![a](https://x.io/a.png)")).toHaveLength(1);
    expect(scanImages("![a](data:image/png;base64,AAA)")).toHaveLength(1);
    expect(scanImages("![a](javascript:alert(1))")).toEqual([]);
    expect(scanImages("![a](./local.png)")).toEqual([]);
  });
  it("strips an optional title", () => {
    expect(scanImages('![a|10](https://x.io/a.png "t")')[0]).toMatchObject({ url: "https://x.io/a.png", width: 10 });
  });
});

describe("scanFootnotes", () => {
  it("separates references and definitions", () => {
    expect(scanFootnotes("text[^1] more")).toEqual([{ from: 4, to: 8, id: "1", isDefinition: false }]);
    expect(scanFootnotes("[^note]: body")).toEqual([{ from: 0, to: 8, id: "note", isDefinition: true }]);
  });
});

describe("frontmatterEndLine", () => {
  it("finds the closing fence", () => {
    expect(frontmatterEndLine(["---", "a: 1", "---", "x"])).toBe(3);
    expect(frontmatterEndLine(["text", "---"])).toBe(0);
    expect(frontmatterEndLine(["---", "a"])).toBe(0);
  });
});

// Each of these took seconds while its pattern rescanned the rest of the text
// from every opening bracket. The bound is deliberately generous.
describe("inline block scanners on unclosed openers", () => {
  const within = (run: () => unknown) => {
    const start = performance.now();
    run();
    expect(performance.now() - start).toBeLessThan(1000);
  };

  it("stays fast on a long run of ![", () => {
    const text = "![".repeat(60000);
    within(() => scanImages(text));
  });

  it("stays fast on a long run of ![](", () => {
    const text = "![](".repeat(30000);
    within(() => scanImages(text));
  });

  it("stays fast on a long run of [^", () => {
    const text = "[^".repeat(60000);
    within(() => scanFootnotes(text));
  });
});

describe("image widget", () => {
  beforeAll(() => {
    // jsdom has no layout; the editor asks for it after a click.
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  });

  function editor(doc: string): EditorView {
    return new EditorView({
      parent: document.body,
      doc,
      extensions: [
        EditorView.decorations.compute(["doc"], (state) => {
          const specs: DecoSpec[] = [];
          buildInlineBlockDecorations(state, new Set(), 0, state.doc.length, specs, []);
          return Decoration.set(specs.map((s) => s.deco.range(s.from, s.to)), true);
        }),
      ],
    });
  }

  it("fetches a remote image only once the reader asks, and shows the local copy", async () => {
    vi.mocked(fetchImageUrl).mockReset().mockResolvedValue("blob:p");
    const view = editor("![x|120](https://evil.io/p.png?d=secret)");
    const load = view.dom.querySelector<HTMLButtonElement>("button.cm-tme-image-remote");
    expect(load?.textContent).toContain("evil.io");
    expect(fetchImageUrl).not.toHaveBeenCalled();
    load?.click();
    // The page policy blocks remote `src`, so the address itself must never be used.
    await vi.waitFor(() => expect(view.dom.querySelector("img.cm-tme-image")?.getAttribute("src")).toBe("blob:p"));
    expect(view.dom.querySelector<HTMLElement>("img.cm-tme-image")?.style.width).toBe("120px");
    expect(fetchImageUrl).toHaveBeenCalledWith("https://evil.io/p.png?d=secret");
    view.destroy();
  });

  it.each([
    ["a loaded remote image", "https://evil.io/p.png", "button.cm-tme-image-remote", "click"],
    ["a broken image", "data:image/png;base64,AAA", "img.cm-tme-image", "error"],
  ])("keeps the note text when the preview swaps in %s", async (_name, url, target, event) => {
    vi.mocked(fetchImageUrl).mockReset().mockResolvedValue("blob:p");
    const doc = `Before\n\n![x](${url})\n\nAfter`;
    const view = editor(doc);
    const before = view.dom.querySelector(target);
    before?.dispatchEvent(new Event(event));
    await vi.waitFor(() => expect(before?.isConnected).toBe(false));
    // The editor reads changes to its own DOM as typing, on a later tick.
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.dom.querySelector(event === "click" ? "img.cm-tme-image" : ".cm-tme-image-fallback")).not.toBeNull();
    view.destroy();
  });

  it("says so when a remote image fails and lets the reader try again", async () => {
    vi.mocked(fetchImageUrl).mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("blob:p");
    const view = editor("![x](https://evil.io/p.png)");
    const load = view.dom.querySelector<HTMLButtonElement>("button.cm-tme-image-remote");
    load?.click();
    await vi.waitFor(() => expect(load?.textContent).toContain("Image could not be loaded"));
    load?.click();
    await vi.waitFor(() => expect(view.dom.querySelector("img.cm-tme-image")).not.toBeNull());
    view.destroy();
  });

  it("shows a data image at once", () => {
    const view = editor("![x](data:image/png;base64,AAA)");
    expect(view.dom.querySelector("img.cm-tme-image")).not.toBeNull();
    view.destroy();
  });
});
