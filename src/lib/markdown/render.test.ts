// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderMarkdownToHtml } from "./render";

describe("renderMarkdownToHtml — Obsidian extensions", () => {
  it("terminates footnotes at sibling definitions, headings and lists", () => {
    const html = renderMarkdownToHtml("Claim[^1].\n[^1]: First.\n[^2]: Second.\n# Heading\n- item");
    expect(html).toContain('id="fn-1"');
    expect(html).toContain('id="fn-2"');
    expect(html).toContain('Second.</p>');
    expect(html).toContain('<h1>Heading</h1>');
    expect(html).toContain('<li>item</li>');
  });

  it("marks the containing ordered task list, not a previous closed list", () => {
    const html = renderMarkdownToHtml("- plain\n- other\n\n1. [ ] task");
    expect(html).toContain('<ul>');
    expect(html).not.toContain('<ul class="contains-task-list">');
    expect(html).toContain('<ol class="contains-task-list">');
  });
  it("renders task lists as disabled checkboxes", () => {
    const html = renderMarkdownToHtml("- [ ] todo\n- [x] done");
    expect(html).toContain('class="contains-task-list"');
    expect(html).toMatch(/<li class="task-list-item"><input type="checkbox" class="task-list-checkbox" disabled> todo/);
    expect(html).toMatch(/disabled checked> done/);
  });

  it("renders callouts with a typed class and a title", () => {
    const html = renderMarkdownToHtml("> [!WARNING] Dikkat\n> Gövde metni.");
    expect(html).toContain('class="callout callout-warning" data-callout="warning"');
    expect(html).toContain('<div class="callout-title">Dikkat</div>');
    expect(html).toContain("<p>Gövde metni.</p>");
  });

  it("uses the callout type as the title when none is given", () => {
    const html = renderMarkdownToHtml("> [!note]\n> Body");
    expect(html).toContain('<div class="callout-title">Note</div>');
    expect(html).toContain("<p>Body</p>");
  });

  it("renders wikilinks and embeds without exposing raw brackets", () => {
    const html = renderMarkdownToHtml("See [[Softmax|the softmax note]] and ![[img.png]].");
    expect(html).toContain('<a class="wikilink" href="#" data-wikilink="Softmax">the softmax note</a>');
    expect(html).toContain('<span class="wikilink-embed" data-wikilink="img.png">img.png</span>');
    expect(html).not.toContain("[[");
  });

  it("escapes HTML inside wikilink targets", () => {
    const html = renderMarkdownToHtml('[[<img src=x onerror=alert(1)>]]');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("renders footnote references and definitions in place", () => {
    const html = renderMarkdownToHtml("Claim[^1].\n\n[^1]: Source text.");
    expect(html).toContain('<sup class="footnote-ref"><a href="#fn-1">1</a></sup>');
    expect(html).toMatch(
      /<p class="footnote-def" id="fn-1">\s*<sup class="footnote-label">1<\/sup> Source text\.<\/p>/,
    );
  });

  it("renders ==highlight== as <mark>", () => {
    const html = renderMarkdownToHtml("A ==key idea== here.");
    expect(html).toContain("<mark>key idea</mark>");
  });

  it("still renders plain CommonMark exactly as before", () => {
    const html = renderMarkdownToHtml("Para one.\n\nPara two.\n\n---\n\n## H2");
    expect(html).toContain("<p>Para one.</p>");
    expect(html).toContain("<p>Para two.</p>");
    expect(html).toContain("<hr>");
    expect(html).toContain("<h2>H2</h2>");
  });
});

// Each of these took seconds while its pattern rescanned the rest of the text
// from every opening bracket. The bound is deliberately generous.
describe("renderMarkdownToHtml on unclosed openers", () => {
  const within = (run: () => unknown) => {
    const start = performance.now();
    run();
    expect(performance.now() - start).toBeLessThan(1000);
  };

  it("stays fast on a long run of [§", () => {
    const text = "[§".repeat(60000);
    within(() => renderMarkdownToHtml(text));
  });

  it("stays fast on a long run of [^", () => {
    const text = "[^".repeat(60000);
    within(() => renderMarkdownToHtml(text));
  });

  it("stays fast on a long run of [^a", () => {
    const text = "[^a".repeat(40000);
    within(() => renderMarkdownToHtml(text));
  });
});

describe("renderMarkdownToHtml — remote resources", () => {
  const dom = (text: string) => new DOMParser().parseFromString(renderMarkdownToHtml(text), "text/html");

  it.each(["https://evil.io/p.png?d=secret", "//evil.io/p.png?d=secret"])(
    "does not load the remote image %s; it offers a link that names the host",
    (url) => {
      const html = dom(`![chart](${url})`);
      expect(html.querySelector("img")).toBeNull();
      const link = html.querySelector("a");
      expect(link?.getAttribute("href")).toBe(url);
      expect(link?.getAttribute("target")).toBe("_blank");
      expect(link?.textContent).toContain("chart");
      expect(link?.textContent).toContain("evil.io");
      expect(link?.textContent).not.toContain("secret");
    },
  );

  it("does not nest a link when the remote image is itself a link", () => {
    const html = dom("[![badge](https://img.io/b.png)](https://site.io)");
    expect(html.querySelector("img")).toBeNull();
    expect(html.querySelectorAll("a")).toHaveLength(1);
    expect(html.querySelector("a")?.getAttribute("href")).toBe("https://site.io");
    expect(html.querySelector("a")?.textContent).toContain("img.io");
  });

  it("escapes a hostile alt text", () => {
    expect(renderMarkdownToHtml('![<img src=x>](https://evil.io/a.png)')).not.toContain("<img");
  });

  it.each(["a.png", "data:image/png;base64,AAA"])("keeps showing the local image %s", (url) => {
    expect(dom(`![x](${url})`).querySelector("img")?.getAttribute("src")).toBe(url);
  });

  it("opens a protocol-relative link outside the app window", () => {
    const link = dom("[x](//evil.io/page)").querySelector("a");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noreferrer");
  });

  it("leaves in-app links in the window", () => {
    expect(dom("[x](/w/1/notes)").querySelector("a")?.hasAttribute("target")).toBe(false);
  });
});
