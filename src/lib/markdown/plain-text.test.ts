import { describe, expect, it } from "vitest";
import { markdownToPlainText } from "./plain-text";

describe("markdownToPlainText", () => {
  it.each([
    ["emphasis", "Şiddetine değil **frekansına** *bağlıdır*, ~~hıza~~ ==değil==.", "Şiddetine değil frekansına bağlıdır, hıza değil."],
    ["emphasis before a Turkish suffix", "**frekans**ına ve *eşik*ten", "frekansına ve eşikten"],
    ["links, images and inline code", "Bkz. [eşik](https://a.b/c_d) ve `v_0 * 2` ![Şekil 1](x.png)", "Bkz. eşik ve v_0 * 2 Şekil 1"],
    ["bare addresses", "https://a.b/x_y_z <https://c.d/e_f>", "https://a.b/x_y_z https://c.d/e_f"],
    ["headings", "## 2.1 **Işık**\n\nMetin.\n\n---\n\nSon.", "2.1 Işık\n\nMetin.\n\nSon."],
    ["bullets", "Giriş:\n\n- **bir**\n- iki\n  * üç\n- [ ] dört", "Giriş:\n\nbir\niki\nüç\ndört"],
    ["quotes", "> Bir *söz*.", "Bir söz."],
    ["tables", "| a | b |\n|---|---|\n| **1** | 2 |", "a | b\n1 | 2"],
    ["escaped characters", "5 \\* 3 ve a\\_b &amp; c", "5 * 3 ve a_b & c"],
    ["footnotes", "Olay[^1].\n\n[^1]: Kaynak", "Olay[1].\n\n[1] Kaynak"],
    ["raised and lowered text", "x<sup>2</sup> ve H<sub>2</sub>O", "x^2 ve H_2O"],
  ])("removes the markup of %s", (_name, markdown, plain) => {
    expect(markdownToPlainText(markdown)).toBe(plain);
  });

  it.each([
    ["inline formulas", "Enerji $E_k = h*f - W_{0}$ ve $a*b*c$ olur."],
    ["block formulas", "Yani\n\n$$\n\\sum_{i} x_i * y_i\n$$"],
    ["products", "a*b*c, 2*x + 3*(y) ve 2**3**4"],
    ["comparisons", "a==b&&c==d"],
    ["identifiers", "snake_case_name, __init__ ve C# ile #etiket"],
    ["unpaired signs", "5 * 3 = 15, *args, **kwargs, $5 ve $10"],
    ["bare LaTeX", "\\int f(x)\\,dx, \\{a\\} ve \\(x\\)"],
    ["numbered lines", "1905. yılda\nEinstein açıkladı."],
    ["numbered steps", "3. Işığı aç\n4. Ölç"],
    ["lines", "bir\niki"],
  ])("keeps %s", (_name, text) => {
    expect(markdownToPlainText(text)).toBe(text);
  });

  it("keeps code as written, without its fences", () => {
    expect(markdownToPlainText("Kod:\n\n```python\n# yorum\nx = a*b*c\n    y = __name__\n```\n\n**Son**"))
      .toBe("Kod:\n\n# yorum\nx = a*b*c\n    y = __name__\n\nSon");
  });

  it("reads a passage that starts inside a code block like the reader does", () => {
    expect(markdownToPlainText("x = 1\n```\n\n**Sonuç** budur.")).toBe("x = 1\n\nSonuç budur.");
  });
});
