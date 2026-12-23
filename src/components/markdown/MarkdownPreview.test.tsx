import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchImageUrl } from "@/lib/markdown/fetch-image";
import { MarkdownPreview } from "./MarkdownPreview";
import type { ChunkRecord } from "@/lib/db/types";

vi.mock("@/lib/markdown/fetch-image", () => ({ fetchImageUrl: vi.fn() }));

describe("custom renderer", () => {
  it("mounts what the caller's renderer returns instead of the default one", () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownPreview, { text: "# a", render: (text: string) => `<p>${text.length} chars</p>` }),
    );
    expect(html).toContain("<p>3 chars</p>");
    expect(html).not.toContain("<h1>");
  });
});

function renderMd(text: string, chunks?: ChunkRecord[]): string {
  return renderToStaticMarkup(
    createElement(MarkdownPreview, {
      text,
      ...(chunks ? { citationChunks: chunks, onCitationClick: () => {} } : {}),
    }),
  );
}

function pres(html: string): string[] {
  return html.match(/<pre[\s\S]*?<\/pre>/g) ?? [];
}

describe("MarkdownPreview (markdown-it engine)", () => {
  it("renders every heading level as a real heading element", () => {
    const html = renderMd(
      ["# One", "## Two", "### Three", "#### Four", "##### Five", "###### Six"].join(
        "\n\n",
      ),
    );
    for (let level = 1; level <= 6; level += 1) {
      expect(html).toContain(`<h${level}>`);
    }
  });

  it("renders fenced code as a styled, highlightable block", () => {
    const html = renderMd(["```js", "const x = 1;", "```"].join("\n"));
    expect(html).toContain('class="markdown-code-block"');
    expect(html).toContain("hljs");
    expect(html).toContain("language-js");
  });

  it("leaves a bare ``` block plain (no auto-detected colouring), like VS Code", () => {
    const html = renderMd(["```", "just some text", "```"].join("\n"));
    expect(pres(html).length).toBe(1);
    // No language class and no hljs token spans for an unlabelled block.
    expect(html).not.toContain("language-");
    expect(html).not.toContain("hljs-");
  });

  it("renders inline code with the inline-code class", () => {
    const html = renderMd("use `npm install` first");
    expect(html).toContain('class="markdown-inline-code"');
  });

  it("renders KaTeX for inline and display math", () => {
    const html = renderMd(
      ["Inline $x^2$ here.", "", "$$\\frac{a}{b} = c$$"].join("\n"),
    );
    expect(html).toContain("katex");
  });

  it("opens external links in a new tab", () => {
    const html = renderMd("[site](https://example.com)");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer"');
  });
});

describe("MarkdownPreview unbalanced fences", () => {
  // Regression guard for the inverted-markdown bug: an unclosed ``` fence above
  // a section used to flip every fence below it, trapping prose, headings,
  // blockquotes and $$ math inside code boxes. markdown-it tolerates it and the
  // fence balancer closes it at the heading.
  const html = renderMd(
    [
      "```python",
      "x = tokenize(text)", // fence the LLM forgot to close
      "",
      "## Bag of Words",
      "",
      "**Sıra kaybolur.**",
      "",
      "$$\\frac{\\partial h_i}{\\partial h_{i-1}} = W_h$$",
      "",
      "```",
      "Cümle 1",
      "```",
      "",
      "> Önemli not.",
    ].join("\n"),
  );

  it("keeps prose, headings, blockquotes and math out of code boxes", () => {
    const code = pres(html).join(" ");
    expect(code).not.toContain("Sıra kaybolur");
    expect(html).toContain("<h2>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("katex");
  });

  it("renders the real fenced block as code", () => {
    expect(pres(html).some((b) => b.includes("Cümle 1"))).toBe(true);
  });
});

describe("MarkdownPreview citations", () => {
  const chunk = {
    id: "c1",
    sourceId: "s1",
    workspaceId: "w1",
    index: 0,
    text: "body",
    section: "Intro",
  } as unknown as ChunkRecord;

  it("renders a resolvable [§ref] as an active citation button", () => {
    const html = renderMd("See [§Intro] for details.", [chunk]);
    expect(html).toContain('data-citation-ref="Intro"');
    expect(html).toContain("<button");
    expect(html).not.toContain("disabled");
  });

  it("renders an unresolvable citation as a disabled button", () => {
    const html = renderMd("See [§Nowhere] for details.", [chunk]);
    expect(html).toContain('data-citation-ref="Nowhere"');
    expect(html).toContain("disabled");
  });
});

describe("MarkdownPreview DOM", () => {
  it("leaves its rendered DOM alone when re-rendered with the same text", () => {
    const { container, rerender } = render(createElement(MarkdownPreview, { text: "Foton enerjisi", labels: { copy: "Copy" } }));
    container.querySelector("p")?.classList.add("ring-accent");

    rerender(createElement(MarkdownPreview, { text: "Foton enerjisi", labels: { copy: "Copy" } }));

    expect(container.querySelector("p")).toHaveClass("ring-accent");
  });
});

describe("remote images", () => {
  beforeEach(() => {
    vi.mocked(fetchImageUrl).mockReset();
  });

  it("loads one in place only when it is clicked, as local data the page policy allows", async () => {
    vi.mocked(fetchImageUrl).mockResolvedValue("blob:chart");
    const { container } = render(<MarkdownPreview text="![chart](https://tracker.example/p.png)" />);
    expect(container.querySelector("img")).toBeNull();
    expect(fetchImageUrl).not.toHaveBeenCalled();

    await userEvent.setup().click(screen.getByRole("link", { name: /tracker\.example/ }));

    await waitFor(() => expect(container.querySelector("img")).toHaveAttribute("src", "blob:chart"));
    expect(fetchImageUrl).toHaveBeenCalledWith("https://tracker.example/p.png");
    expect(container.querySelector("img")).toHaveAttribute("alt", "chart");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("says so when one cannot be loaded and then leaves the link usable", async () => {
    vi.mocked(fetchImageUrl).mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    render(<MarkdownPreview text="![chart](https://tracker.example/p.png)" />);

    await user.click(screen.getByRole("link", { name: /tracker\.example/ }));

    const link = await screen.findByRole("link", { name: /yüklenemedi/ });
    expect(link).toHaveAttribute("href", "https://tracker.example/p.png");
    await user.click(link);
    expect(fetchImageUrl).toHaveBeenCalledOnce();
  });
});
