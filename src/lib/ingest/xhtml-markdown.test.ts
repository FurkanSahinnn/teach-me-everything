import { describe, expect, it } from "vitest";
import { renderMarkdownToHtml } from "@/lib/markdown/render";
import { xhtmlToMarkdown } from "./xhtml-markdown";
import { parseXml } from "./xml";

const convert = (html: string): string => xhtmlToMarkdown(parseXml(html, { html: true })).join("\n\n");
/** What the reader shows, without layout. */
const shown = (html: string): string => renderMarkdownToHtml(convert(html)).replace(/\n+/g, "");

describe("xhtmlToMarkdown", () => {
  it("writes headings, paragraphs and emphasis", () => {
    expect(convert("<h2>Işık <em>ve</em><br/>gölge</h2>\n<div>Bir <b>kalın</b>,\n <i> eğik </i>söz.<p>Yeni</p>son</div>"))
      .toBe("## Işık ve gölge\n\nBir **kalın**, *eğik* söz.\n\nYeni\n\nson");
  });

  it("only writes emphasis that Markdown will read as emphasis", () => {
    expect(shown('<p><i>“Merhaba”</i>dedi, <i>a</i><i>b</i>, <b><i>c</i></b>, <b> </b><i>son</i>ra</p>'))
      .toBe("<p>“Merhaba”dedi, <em>ab</em>, <em><strong>c</strong></em>, <em>son</em>ra</p>");
  });

  it("writes nested, numbered and multi-paragraph lists", () => {
    expect(convert('<ol start="2"><li>Bir<ul><li>a</li><li>b<ol><li>x</li></ol></li></ul></li><li><p>İki</p><p>devam</p></li></ol>'))
      .toBe("2. Bir\n   - a\n   - b\n     1. x\n3. İki\n\n   devam");
  });

  it("writes tables with spans, and treats layout tables as text", () => {
    expect(convert('<table><caption>Tablo 1</caption><thead><tr><th>A</th><th>B</th><th>C</th></tr></thead><tbody><tr><td rowspan="2">1</td><td colspan="2">2|3</td></tr><tr><td>4</td><td>5<br/>6</td></tr></tbody></table>'))
      .toBe("Tablo 1\n\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2\\|3 |  |\n|  | 4 | 5 6 |");
    expect(convert("<table><tr><td><h2>Başlık</h2><p>metin</p></td></tr></table>")).toBe("## Başlık\n\nmetin");
  });

  it("writes quotes, code, definitions and line breaks", () => {
    expect(convert("<blockquote><p>Söz</p><p>Kim</p></blockquote><pre><code class=\"language-python\">\ndef f():\n    return `1`\n</code></pre><p>a <code>x*y</code></p><dl><dt>Ozmoz</dt><dd>Suyun geçişi</dd></dl><p>dize 1<br/>dize 2</p><hr/>"))
      .toBe("> Söz\n>\n> Kim\n\n```python\ndef f():\n    return `1`\n```\n\na `x*y`\n\n**Ozmoz:** Suyun geçişi\n\ndize 1  \ndize 2\n\n---");
  });

  it("finds headings inside links and skips what is not text", () => {
    expect(convert('<body><a id="x"><h1>Bölüm</h1></a><script>alert(1)</script><nav><ol><li>içindekiler</li></ol></nav><span epub:type="pagebreak">12</span><img src="http://izle.test/a.png" alt="foto"/><p hidden="">gizli</p><p>me\u00adtin</p></body>'))
      .toBe("# Bölüm\n\nmetin");
  });

  it("counts from zero when the book does", () => {
    expect(convert('<ol start="0"><li>a</li><li>b</li></ol>')).toBe("0. a\n1. b");
    expect(convert('<ol><li value="0">a</li><li>b</li></ol>')).toBe("0. a\n1. b");
  });

  it("leaves out page numbers of the printed book, however they are marked", () => {
    expect(convert('<p>one <span role="doc-pagebreak" id="p12">12</span>two</p>')).toBe("one two");
  });

  it("keeps formulas", () => {
    expect(convert('<p>E = mc<sup>2</sup>, H<sub>2</sub>O, x<sup>k+1</sup>, 1<sup>st</sup>, 1923<a epub:type="noteref">4</a></p>')).toBe("E = mc², H₂O, x^(k+1), 1st, 1923⁴");
    expect(convert('<p><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">\\frac{a*b}{2}</annotation></semantics></math> ve <math><mfrac><mi>a</mi><mrow><mi>b</mi><mo>+</mo><mn>1</mn></mrow></mfrac></math></p>'))
      .toBe("$\\frac{a*b}{2}$ ve a/(b+1)");
  });

  it("shows source characters as they are, and nothing they could inject", () => {
    const text = "&lt;img src=x onerror=alert(1)&gt; &lt;u&gt;u&lt;/u&gt; *a* _b_ __init__ a_b `c` $5 ve $6$ [x](javascript:1) ![i](http://izle.test/i.png) [[not]] [^1] [§s] ==m== ~~s~~ C:\\*";
    const plain = "&lt;img src=x onerror=alert(1)&gt; &lt;u&gt;u&lt;/u&gt; *a* _b_ __init__ a_b `c` $5 ve $6$ [x](javascript:1) ![i](";
    const html = shown(`<p>${text}</p>`);
    expect(html).toContain(plain);
    expect(html).toContain("[[not]] [^1] [§s] ==m== ~~s~~ C:\\*</p>");
    expect(html).not.toMatch(/<(?:img|u|em|strong|mark|s|code|button|script)\b/);
    for (const line of ["# a", "> a", "---", "===", "+ a", "* a", "~~~", "```", "[a]: http://x.test"]) {
      expect(renderMarkdownToHtml(convert(`<p>önce<br/>${line.replace(">", "&gt;")}</p>`))).not.toMatch(/<(?:h\d|blockquote|hr|ul|pre)\b/);
    }
  });

  it("bounds what deep nesting and spans can blow up to", () => {
    expect(convert("<ul><li>x".repeat(60)).length).toBeLessThan(2_000);
    expect(convert('<table><tr><td colspan="99999999" rowspan="99999999">a</td><td>b</td></tr></table>').length).toBeLessThan(1_000);
  });

  it("stays fast on hostile paragraphs", () => {
    const started = performance.now();
    for (const piece of ["[a", "*", "_", "a_", "`", "<br/>", "\\", "$", "=", "<i> </i>", "<b><i>.</i></b>"]) convert(`<p>${piece.repeat(50_000)}</p>`);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
