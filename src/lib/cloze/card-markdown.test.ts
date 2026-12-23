// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderCardHtml } from "./card-markdown";

const labels = { blank: "blank", hint: (hint: string) => `blank, hint: ${hint}` };
const dom = (text: string, options: Partial<Parameters<typeof renderCardHtml>[1]> = {}) => {
  const root = document.createElement("div");
  root.innerHTML = renderCardHtml(text, { labels, ...options });
  return root;
};
/** What the reader sees, with line breaks where the text breaks. */
const shown = (text: string) => dom(text).textContent!.replace(/\u200B/g, "").replace(/\u00A0/g, " ").trim();
const formatted = (text: string) => dom(text).querySelector(":not(p):not(br)") !== null;

describe("plain text written before cards had formatting", () => {
  it.each([
    ["ilk satır\nikinci satır"],
    ["# başlık değil"],
    ["1. birinci\n2. ikinci"],
    ["- eksi\n* yıldız\n+ artı"],
    ["> 5 olmalı"],
    ["a\n---\nb\n==="],
    ["a < b > c, <div>x</div> ve &amp; &copy;"],
    ["5$ ile 10$"],
    ["$5 and $10"],
    ["Dolar $ ile Euro $ farkı"],
    ["($) ve ($)"],
    ["TL$, sonra US$ kullan"],
    ["__init__ ve _private ile snake_case_adı"],
    ["2*3*4 = 24, x**2 + y**2"],
    ["f(x)*g(x)*h"],
    ["a * b * c"],
    ["main.py ve node.js"],
    ["arr[i](x) çağrısı"],
    ["[1]: kaynak"],
    ["C:\\Users\\x ve \\d\\. ifadesi"],
    ["$$ kabuk değişkenidir\nsonraki satır"],
    ["<user@example.com>"],
  ])("shows %j as typed", (text) => {
    expect(shown(text)).toBe(text);
    expect(formatted(text)).toBe(false);
  });

  it("keeps single line breaks and indentation visible", () => {
    const root = dom("if x:\n    return 1\n\tson");
    expect(root.querySelectorAll("br")).toHaveLength(2);
    expect(shown("if x:\n    return 1")).toBe("if x:\n    return 1");
    expect(dom("    girintili").textContent).toContain("\u00A0\u00A0\u00A0\u00A0girintili");
    expect(dom("    girintili").querySelector("pre")).toBeNull();
  });
});

describe("Markdown and math", () => {
  it("renders bold, italic, code, fences and tables", () => {
    expect(dom("**kalın** ve *eğik*, **Ankara**'da").querySelectorAll("strong, em")).toHaveLength(3);
    expect(dom("`a_b` kodu").querySelector("code")?.textContent).toBe("a_b");
    expect(dom("```\nx = 1\n  y = 2\n```").querySelector("pre")!.textContent).toBe("x = 1\n  y = 2\n");
    expect(dom("a | b\n--|--\n1 | 2").querySelector("table")).not.toBeNull();
    expect(dom("\\*yıldız\\* ve \\$5").textContent!.trim()).toBe("*yıldız* ve $5");
  });

  it("renders inline and display math", () => {
    expect(dom("Enerji $E = mc^2$ olur").querySelector(".katex")).not.toBeNull();
    expect(dom("$$\n\\sum_{i=1}^{n} i\n$$").querySelector(".katex-display")).not.toBeNull();
    expect(dom("Türkçe $x_1$'dir").querySelector(".katex")).not.toBeNull();
  });

  it("never turns source text into markup, scripts or automatic image requests", () => {
    const root = dom('<img src=x onerror=alert(1)> [x](javascript:alert(1)) ![kedi](https://example.com/k.png) $\\href{javascript:alert(1)}{y}$');
    expect(root.querySelector("img, script, [onerror], [href^='javascript']")).toBeNull();
    expect(root.querySelector(".markdown-remote-image")?.getAttribute("href")).toBe("https://example.com/k.png");
    expect(dom("[site](https://example.com)").querySelector("a")?.getAttribute("target")).toBe("_blank");
  });
});

describe("blanks", () => {
  const cloze = (text: string, revealed: boolean) => dom(text, { cloze: { index: 1, revealed } });

  it("hides and then fills a word inside bold text", () => {
    const hidden = cloze("**Başkent {{c1::Ankara}}**", false);
    expect(hidden.querySelector("strong .card-cloze-blank")).not.toBeNull();
    expect(hidden.textContent!.trim()).toBe("Başkent [...]blank");
    expect(cloze("**Başkent {{c1::Ankara}}**", true).querySelector("strong mark")?.textContent).toBe("Ankara");
  });

  it("shows the hint and leaves the other deletions as words", () => {
    const root = cloze("{{c2::Işık}} bir {{c1::dalga::tür}}", false);
    expect(root.textContent!.trim()).toBe("Işık bir [tür]blank, hint: tür");
  });

  it("puts a blank, then the highlighted term, inside a formula", () => {
    const hidden = cloze("$E = {{c1::mc^2}}$", false);
    expect(hidden.querySelector(".katex .card-cloze-blank")).not.toBeNull();
    expect(hidden.querySelector(".sr-only")?.textContent).toBe("blank");
    expect(hidden.innerHTML).not.toContain("mc^2");
    expect(hidden.querySelector(".katex-error")).toBeNull();
    const answer = cloze("$E = {{c1::mc^2}}$", true);
    expect(answer.querySelector(".katex .card-cloze-answer")?.textContent).toContain("mc");
    expect(answer.querySelector(".katex-error")).toBeNull();
  });

  it("handles formulas that are themselves the hidden word, and blanks in code", () => {
    expect(cloze("Alan {{c1::$\\pi r^{2}$}} olur", true).querySelector("mark .katex")).not.toBeNull();
    expect(cloze("`x = {{c1::1}}`", false).querySelector("code .card-cloze-blank")).not.toBeNull();
    expect(cloze("$${{c1::\\frac{a}{b}}} = c$$", false).querySelector(".katex-display .card-cloze-blank")).not.toBeNull();
  });

  it("escapes hidden words and hints", () => {
    const text = '{{c1::<img src=x onerror=alert(1)>::" onload=alert(1)}} ![{{c1::a}}](https://e.com/a.png)';
    for (const revealed of [false, true]) {
      const root = cloze(text, revealed);
      expect(root.querySelector("img, [onerror], [onload]")).toBeNull();
      expect(root.querySelector(".markdown-remote-image")?.getAttribute("href")).toBe("https://e.com/a.png");
    }
  });
});

it("shows an image written as text by the Anki import without a backslash", () => {
  const root = dom("!\\[a](https://example.com/x.png)");
  expect(root.textContent!.trim()).toContain("![a](");
  expect(root.textContent).not.toContain("\\");
  expect(root.querySelector(".markdown-remote-image")).toBeNull();
});

describe("compact line", () => {
  it("flattens blocks and lines and keeps math, without links", () => {
    const root = dom("**a**\n$$x^2$$\n[b](https://example.com) ![c](https://example.com/c.png)", { compact: true });
    expect(root.querySelector("p, br, a, img, pre")).toBeNull();
    expect(root.querySelector(".katex")).not.toBeNull();
    expect(root.querySelector(".katex-display")).toBeNull();
    expect(root.textContent).toContain("c");
  });
});

describe("renderCardHtml on very long text", () => {
  const labels = { blank: "boşluk", hint: (hint: string) => hint };

  it("flattens a long run of spaces in linear time", () => {
    const start = performance.now();
    renderCardHtml("a" + "\u00a0".repeat(200_000) + "a", { labels, compact: true });
    renderCardHtml("$$" + " ".repeat(200_000) + "x$$", { labels, compact: true });
    expect(performance.now() - start).toBeLessThan(2000);
    expect(renderCardHtml("a  \n  b $$ x $$", { labels, compact: true })).toContain("a b ");
  }, 60_000);

  it("shows a very long formula as text", () => {
    const formula = "x+".repeat(100_000) + "x";
    for (const text of [`$${formula}$`, `$$${formula}$$`]) {
      const start = performance.now();
      const html = renderCardHtml(text, { labels });
      expect(performance.now() - start).toBeLessThan(2000);
      expect(html).not.toContain("katex");
      expect(html).toContain("x+x+");
    }
    expect(renderCardHtml("$x^2$", { labels })).toContain("katex");
  }, 60_000);
});
