import { describe, expect, it } from "vitest";
import { formulaText } from "./document-markdown";
import { parseXml } from "./xml";

const formula = (xml: string): string => formulaText(parseXml(xml));
const r = (text: string): string => `<m:r><m:t>${text}</m:t></m:r>`;
const e = (body: string): string => `<m:e>${body}</m:e>`;
const f = (num: string, den: string): string => `<m:f><m:fPr/><m:num>${num}</m:num><m:den>${den}</m:den></m:f>`;
const sup = (base: string, power: string): string => `<m:sSup>${e(base)}<m:sup>${power}</m:sup></m:sSup>`;
const d = (props: string, ...parts: string[]): string => `<m:d><m:dPr>${props}</m:dPr>${parts.map(e).join("")}</m:d>`;
const accent = (chr: string, base: string): string => `<m:acc><m:accPr><m:chr m:val="${chr}"/></m:accPr>${e(base)}</m:acc>`;

describe("formulaText", () => {
  it("never lets an exponent run into its base or into what follows", () => {
    expect(formula(sup(r("e"), r("kt")))).toBe("e^(kt)");
    expect(formula(sup(r("e"), r("(x+1)")))).toBe("e^(x+1)");
    expect(formula(sup(r("x"), r("k")) + r("y"))).toBe("x^k y");
    expect(formula(sup(r("x"), r("k")) + r("=1"))).toBe("x^k=1");
    expect(formula(sup(r("x"), r("2")) + r("y"))).toBe("x²y");
    expect(formula(sup(sup(r("x"), r("k")), r("2")))).toBe("(x^k)²");
    expect(formula("<msubsup><mi>x</mi><mi>i</mi><mi>n</mi></msubsup>")).toBe("x_iⁿ");
    expect(formula("<msup><mi>x</mi><mi>k</mi></msup><mo>&#x2062;</mo><mi>y</mi>")).toBe("x^k y");
    expect(formula(sup(r("f"), r("′")) + r("(x)"))).toBe("f′(x)");
  });

  it("tells a fraction from the factors around it", () => {
    expect(formula(f(r("1"), r("2")) + r("mv"))).toBe("(1/2)mv");
    expect(formula(f(r("1"), r("2mv")))).toBe("1/(2mv)");
    expect(formula(r("m") + f(r("1"), r("2")))).toBe("m(1/2)");
    expect(formula(r("x=") + f(r("a+b"), r("2")) + r("+1"))).toBe("x=(a+b)/2+1");
    expect(formula(f(r("a"), r("b")) + f(r("c"), r("d")))).toBe("(a/b)(c/d)");
    expect(formula(f(f(r("a"), r("b")), r("c")))).toBe("(a/b)/c");
    expect(formula(sup(f(r("a"), r("b")), r("2")))).toBe("(a/b)²");
    expect(formula(f(r("1"), r("2")) + r("|x|"))).toBe("(1/2)|x|");
    expect(formula(f(r("1"), r("2")) + r("∑x"))).toBe("(1/2)∑x");
    expect(formula(r("n!") + f(r("1"), r("2")))).toBe("n!(1/2)");
    expect(formula("<mfrac><mn>1</mn><mn>2</mn></mfrac><mo>&#x2062;</mo><mi>x</mi>")).toBe("(1/2)x");
    expect(formula("<mn>2</mn><mo>&#x2064;</mo><mfrac><mn>1</mn><mn>2</mn></mfrac>")).toBe("2+1/2");
    expect(formula(sup(r("x"), f(r("1"), r("2"))))).toBe("x^(1/2)");
  });

  it("keeps the kind of brackets", () => {
    expect(formula(d("", r("x")))).toBe("(x)");
    expect(formula(d('<m:begChr m:val="|"/><m:endChr m:val="|"/>', r("x")))).toBe("|x|");
    expect(formula(d('<m:begChr m:val="["/><m:sepChr m:val=","/>', r("0"), r("1")))).toBe("[0,1)");
    expect(formula("<mfenced><mi>a</mi><mi>b</mi></mfenced>")).toBe("(a,b)");
    expect(formula('<mfenced separators="; ,"><mi>x</mi><mi>a</mi><mi>b</mi></mfenced>')).toBe("(x;a,b)");
  });

  it("keeps the degree of a root", () => {
    const rad = (deg: string) => `<m:rad><m:radPr/><m:deg>${deg}</m:deg>${e(r("x"))}</m:rad>`;
    expect(formula(rad(""))).toBe("√(x)");
    expect(formula(rad(r("3")))).toBe("∛(x)");
    expect(formula(rad(r("n")))).toBe("(x)^(1/n)");
    expect(formula(rad(r("n+1")))).toBe("(x)^(1/(n+1))");
    expect(formula(sup(rad(r("n")), r("2")))).toBe("((x)^(1/n))²");
    expect(formula("<mroot><mi>x</mi><mn>3</mn></mroot>")).toBe("∛(x)");
  });

  it("keeps bars, hats and arrows", () => {
    expect(formula(accent("\u0305", r("x")))).toBe("x\u0305");
    expect(formula(accent("\u20D7", r("AB")))).toBe("vec(AB)");
    expect(formula(`<m:acc>${e(r("p"))}</m:acc>`)).toBe("p\u0302");
    expect(formula(`<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${e(r("x"))}</m:bar>`)).toBe("x\u0305");
    expect(formula("<mover><mi>x</mi><mo>¯</mo></mover>")).toBe("x\u0305");
    expect(formula("<mover><mi>v</mi><mo>→</mo></mover>")).toBe("v\u20D7");
    expect(formula("<munder><mi>x</mi><mo>_</mo></munder>")).toBe("underline(x)");
    const brace = "<mover><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mo>⏞</mo></mover>";
    expect(formula(brace)).toBe("a+b");
    expect(formula(`<mover>${brace}<mi>n</mi></mover>`)).toBe("a+b (n)");
  });

  it("keeps the lines of an equation array, limits and function names apart", () => {
    expect(formula(d('<m:begChr m:val="{"/><m:endChr m:val=""/>', `<m:eqArr><m:eqArrPr/>${e(r("x+y=1"))}${e(r("x-y=2"))}</m:eqArr>`)))
      .toBe("{x+y=1; x-y=2");
    const lim = `<m:limLow>${e(r("lim"))}<m:lim>${r("n→∞")}</m:lim></m:limLow>`;
    expect(formula(`<m:func><m:fName>${lim}</m:fName>${e(r("a"))}</m:func>`)).toBe("lim_(n→∞) a");
    const func = (name: string, body: string) => `<m:func><m:fName>${r(name)}</m:fName>${e(body)}</m:func>`;
    expect(formula(func("sin", r("x")) + func("cos", r("x")) + r("y"))).toBe("sin x cos x y");
    expect(formula(func("sin", f(r("x"), r("2"))) + r("+1"))).toBe("sin(x/2)+1");
    expect(formula(func("ln", d("", r("a"))) + r("b"))).toBe("ln(a)b");
    expect(formula("<mi>sin</mi><mo>&#x2061;</mo><mi>x</mi>")).toBe("sin x");
    expect(formula(`<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${r("i=1")}</m:sub><m:sup>${r("n")}</m:sup>${e(r("x"))}</m:nary>`)).toBe("∑_(i=1)ⁿ x");
    expect(formula("<munder><mo>lim</mo><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder>")).toBe("lim_(x→0)");
  });
});
