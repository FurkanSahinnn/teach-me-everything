import { describe, expect, it } from "vitest";
import { htmlToMarkdown, plainToMarkdown } from "./html";

const md = (html: string): string => htmlToMarkdown(html).markdown;

describe("htmlToMarkdown", () => {
  it("keeps bold, italic, line breaks and entities", () => {
    expect(md("<b>Işık</b> bir <i>dalga</i>dır<br>x &lt; y &amp;&nbsp;z")).toBe("**Işık** bir *dalga*dır\nx < y & z");
    expect(md("<div>bir</div><div>iki</div>")).toBe("bir\niki");
    expect(md("<b> boşluklu </b>son")).toBe("**boşluklu** son");
  });

  it("keeps lists, code and simple tables", () => {
    expect(md("<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul>")).toBe("- a\n- b\n  - c");
    expect(md("<ol><li>a</li><li>b</li></ol>")).toBe("1. a\n2. b");
    expect(md('<pre><code class="language-js">if (a &lt; b) {\n  c();\n}</code></pre>')).toBe("```js\nif (a < b) {\n  c();\n}\n```");
    expect(md("<code>x = 1</code>")).toBe("`x = 1`");
    expect(md("<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2|3</td></tr></table>")).toBe("| a | b |\n| --- | --- |\n| 1 | 2\\|3 |");
  });

  it("turns every Anki math form into dollar math", () => {
    expect(md("\\(a_1 &lt; b\\) ve \\[x^2\\]")).toBe("$a_1 < b$ ve $$x^2$$");
    expect(md("[$]e^{x}[/$] ile [$$]\\frac{a}{b}[/$$]")).toBe("$e^{x}$ ile $$\\frac{a}{b}$$");
    expect(md("[latex]\\begin{align}a<br>b\\end{align}[/latex]")).toBe("$$\\begin{align}a\nb\\end{align}$$");
    expect(md("[latex]$x$ olur[/latex]")).toBe("$x$ olur");
    expect(md('<anki-mathjax block="true">y</anki-mathjax>')).toBe("$$y$$");
  });

  it("removes scripts, styles, event attributes and remote content", () => {
    const out = md('<style>.a{}</style><script>alert(1)</script><div onclick="evil()">güvenli</div><iframe src="http://x.test/a"></iframe><a href="javascript:alert(1)">bağ</a><!-- not -->');
    expect(out).toBe("güvenli\nbağ");
    expect(md('<img src="https://evil.test/p/track.png?u=1" onerror="x()">')).toBe("[görsel: track.png]");
    expect(md("![x](http://evil.test/a.png)")).not.toContain("![");
  });

  it("marks images and sounds and says when nothing else is left", () => {
    expect(htmlToMarkdown('<img src="kalp.jpg">')).toEqual({ markdown: "[görsel: kalp.jpg]", hasMedia: true, onlyMedia: true });
    expect(htmlToMarkdown("Dinle [sound:a.mp3]", { image: "image", sound: "audio" })).toEqual({ markdown: "Dinle [audio: a.mp3]", hasMedia: true, onlyMedia: false });
    expect(htmlToMarkdown("<div><br></div>")).toEqual({ markdown: "", hasMedia: false, onlyMedia: false });
  });
});

describe("htmlToMarkdown on hostile input", () => {
  const fill = (s: string, n = 100_000) => s.repeat(Math.ceil(n / s.length)).slice(0, n);

  it.each(["[latex]", "[$]", "\\(", "<anki-mathjax", "<anki-mathjax block=true", "<a", "<a \"", "<div>a", "<br>", "<li>", "<ul>", "<b>a", "&nbsp;x", "[sound:", " "])(
    "takes linear time on repeated %j",
    (piece) => {
      const start = performance.now();
      htmlToMarkdown(fill(piece));
      htmlToMarkdown("a" + fill("&nbsp;") + "a");
      plainToMarkdown("a" + fill(piece) + "a");
      // Generous for a busy machine; the quadratic versions took many seconds.
      expect(performance.now() - start).toBeLessThan(2000);
    },
    60_000,
  );

  it("refuses an oversized field or table instead of converting it", () => {
    expect(htmlToMarkdown("a".repeat(100_001))).toMatchObject({ markdown: "", tooLong: true });
    expect(plainToMarkdown("a".repeat(100_001))).toMatchObject({ markdown: "", tooLong: true });
    const wide = "<table><tr>" + "<td>a".repeat(2000) + "<tr><td>a".repeat(2000) + "</table>";
    expect(htmlToMarkdown(wide)).toMatchObject({ markdown: "", tooLong: true });
  });

  it("cannot be tricked into its own placeholders or inherited names", () => {
    expect(md("[$]&#xe000;0&#xe001;[/$]")).toBe("$0$");
    expect(md("a&#xe002;b \ue000" + "0\ue001")).toBe("ab 0");
    expect(md("&valueOf; &constructor;")).toBe("&valueOf; &constructor;");
    expect(md("<constructor>x</constructor>")).toBe("x");
  });

  it.each([
    "!<b></b>[t](https://e.test/p.png)",
    "&#33;[t](https://e.test/p.png)",
    "[$]x$ ![t](https://e.test/p.png) $y[/$]",
    "!<img src=a.png>(https://e.test/p.png)",
    "<pre>```</pre>![t](https://e.test/p.png)",
  ])("never writes a picture for %j", (html) => {
    expect(md(html).replace(/^(`{3,})[^\n]*\n[\s\S]*?\n\1$/gm, "")).not.toContain("![");
    expect(plainToMarkdown(html.replaceAll("<b></b>", "")).markdown).not.toContain("![");
  });
});
