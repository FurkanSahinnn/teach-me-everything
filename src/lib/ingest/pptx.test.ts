import { describe, expect, it } from "vitest";
import { DOCUMENT_LIMITS } from "./document-archive";
import { pack, para, pptx, rels, samplePptx, shape } from "./document-fixtures.test-helpers";
import { readPptx } from "./pptx";

const labels = { slide: "Slayt", notes: "Konuşmacı notları" };
const read = (bytes: Uint8Array, limits = DOCUMENT_LIMITS) => readPptx(bytes, { labels, limits });
const only = (xml: string): string => read(pptx([{ xml }])).chunks[0]!.text;
const failure = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
  return "read without an error";
};

describe("slides", () => {
  it("follow the presentation, not the file names, and keep their number", () => {
    const { chunks, slideCount } = read(pptx([
      { xml: shape("title", para("Birinci")) + shape("", para("a")) },
      { xml: shape("title", para("Gizli")), hidden: true },
      { xml: '<p:pic><p:nvPicPr><p:cNvPr id="3" name="Resim" descr="foto"/></p:nvPicPr></p:pic>' },
      { xml: shape("title", para("Dördüncü")) + shape("", para("d")) },
    ]));
    expect(slideCount).toBe(4);
    expect(chunks.map((c) => [c.index, c.page, c.section, c.text])).toEqual([
      [0, 1, "Birinci", "## Birinci\n\na"],
      [1, 4, "Dördüncü", "## Dördüncü\n\nd"],
    ]);
  });

  it("count from the number the presentation starts at", () => {
    expect(read(pptx([{ xml: shape("title", para("A")) }], {}, ' firstSlideNum="12"')).chunks[0]?.page).toBe(12);
  });

  it("name themselves when they have no title, so the previous title does not stick", () => {
    const { chunks } = read(pptx([{ xml: shape("title", para("Başlık")) }, { xml: shape(null, para("Serbest metin")) }]));
    expect(chunks[1]).toMatchObject({ page: 2, section: "Slayt 2", text: "## Slayt 2\n\nSerbest metin" });
  });

  it("put the title first and leave out numbers, dates and footers", () => {
    expect(only(
      shape("sldNum", para("3")) + shape("ftr", para("Üniversite")) + shape("dt", para("2026")) +
      shape("", para("İçerik")) + shape("ctrTitle", para("Işık ve Ğ")) +
      shape(null, '<a:p><a:r><a:t>Sayfa</a:t></a:r><a:fld type="slidenum"><a:t>3</a:t></a:fld></a:p>'),
    )).toBe("## Işık ve Ğ\n\nİçerik\n\nSayfa");
  });

  it("tell slides with the same title apart, because citations name the title", () => {
    const { chunks } = read(pptx([{ xml: shape("title", para("Örnek *")) }, { xml: shape("title", para("Örnek *")) }, { xml: shape("title", para("Özet")) }]));
    expect(chunks.map((c) => c.section)).toEqual(["Örnek * (Slayt 1)", "Örnek * (Slayt 2)", "Özet"]);
    expect(chunks[0]?.headings).toEqual(["Örnek *"]);
  });

  it("split a long slide into several chunks with the same number", () => {
    const { chunks } = read(pptx([{ xml: shape("title", para("Uzun")) + shape(null, Array.from({ length: 40 }, () => para("Cümle. ".repeat(40))).join("")) }]));
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.page === 1 && c.section === "Uzun")).toBe(true);
  });
});

describe("text", () => {
  it("nests bullets by level, also when a level is skipped", () => {
    expect(only(shape("title", para("L")) + shape("",
      para("Bir") + para("İki", '<a:pPr lvl="1"/>') + para("Üç", '<a:pPr lvl="3"/>') + para("Dört", '<a:pPr lvl="1"/>') + para("Beş"),
    ))).toBe("## L\n\n- Bir\n    - İki\n        - Üç\n    - Dört\n- Beş");
  });

  it("starts a list at its first level even if the slide does not", () => {
    expect(only(shape("title", para("L")) + shape(null, para("a", '<a:pPr lvl="2"/>') + para("b", '<a:pPr lvl="2"/>')))).toBe("## L\n\n- a\n- b");
  });

  it("numbers lists and keeps counting after a nested bullet", () => {
    const auto = '<a:pPr><a:buAutoNum type="arabicPeriod" startAt="3"/></a:pPr>';
    expect(only(shape("title", para("L")) + shape("", para("a", auto) + para("alt", '<a:pPr lvl="1"><a:buChar char="•"/></a:pPr>') + para("b", auto))))
      .toBe("## L\n\n3. a\n    - alt\n4. b");
  });

  it("keeps prose as prose: a lone sentence, or paragraphs that turn bullets off", () => {
    const off = "<a:pPr><a:buNone/></a:pPr>";
    expect(only(shape("title", para("L")) + shape("body", para("Tek cümle.")) + shape("", para("a", off) + para("b", off)))).toBe("## L\n\nTek cümle.\n\na\n\nb");
  });

  it("writes tables, merged cells included", () => {
    const cell = (text: string, attributes = "") => `<a:tc${attributes}><a:txBody>${para(text)}</a:txBody></a:tc>`;
    expect(only(shape("title", para("T")) +
      `<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr>${cell("A|B", ' gridSpan="2"')}${cell("", ' hMerge="1"')}</a:tr><a:tr>${cell("1")}${cell("2")}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
    )).toBe("## T\n\n| A\\|B |  |\n| --- | --- |\n| 1 | 2 |");
  });

  it("marks speaker notes, without the slide number of the notes page", () => {
    const { chunks } = read(pptx([{ xml: shape("title", para("T")) + shape("", para("x")), notes: para("Bunu vurgula.") + para("Soru sor.") }]));
    expect(chunks[0]?.text).toBe("## T\n\nx\n\n> **Konuşmacı notları:** Bunu vurgula.\n>\n> Soru sor.");
  });

  it("reads grouped shapes and only one version of alternate content", () => {
    expect(only(shape("title", para("G")) + `<p:grpSp><p:nvGrpSpPr/><p:grpSp>${shape(null, para("iç"))}</p:grpSp></p:grpSp>` +
      `<mc:AlternateContent><mc:Choice Requires="p14">${shape(null, para("yeni"))}</mc:Choice><mc:Fallback>${shape(null, para("eski"))}</mc:Fallback></mc:AlternateContent>`))
      .toBe("## G\n\niç\n\nyeni");
  });

  it("reads SmartArt from its own part", () => {
    const { chunks } = read(pptx([{
      xml: shape("title", para("S")) + '<p:graphicFrame><a:graphic><a:graphicData><dgm:relIds r:dm="rId7" r:lo="rId8"/></a:graphicData></a:graphic></p:graphicFrame>',
      rels: [["rId7", "diagramData", "../diagrams/data1.xml"]],
    }], { "ppt/diagrams/data1.xml": `<dgm:dataModel><dgm:ptLst><dgm:pt type="doc"/><dgm:pt><dgm:t>${para("Su")}</dgm:t></dgm:pt><dgm:pt><dgm:t>${para("Buhar")}</dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>` }));
    expect(chunks[0]?.text).toBe("## S\n\n- Su\n- Buhar");
  });

  it("keeps exponents and formulas readable", () => {
    expect(only(shape("title", para("F")) + shape(null,
      '<a:p><a:r><a:t>10</a:t></a:r><a:r><a:rPr baseline="30000"/><a:t>5</a:t></a:r><a:r><a:t> ve </a:t></a:r>' +
      "<a14:m><m:oMathPara><m:oMath><m:f><m:fPr/><m:num><m:r><m:t>a+b</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></a14:m></a:p>")))
      .toBe("## F\n\n10⁵ ve (a+b)/2");
  });

  it("shows monospaced text as code, indentation included", () => {
    const line = (text: string) => `<a:p><a:r><a:rPr><a:latin typeface="Consolas"/></a:rPr><a:t>${text}</a:t></a:r></a:p>`;
    expect(only(shape("title", para("K")) + shape(null, line("def f(*a):") + line("    return a")))).toBe("## K\n\n```\ndef f(*a):\n    return a\n```");
  });

  it("does not take the script font Monotype Corsiva for a monospaced one", () => {
    const item = (text: string) => `<a:p><a:r><a:rPr><a:latin typeface="Monotype Corsiva"/></a:rPr><a:t>${text}</a:t></a:r></a:p>`;
    expect(only(shape("title", para("K")) + shape("", item("bir") + item("iki")))).not.toContain("```");
  });

  it("escapes what Markdown would swallow", () => {
    expect(only(shape("title", para("# Diyez")) + shape(null, para("**kwargs ve ![x](http://izle.test/a.png) &lt;b&gt;") + para("---"))))
      .toBe("## \\# Diyez\n\n\\*\\*kwargs ve !\\[x](http://izle.test/a.png) <b>\n\n\\---");
  });
});

describe("files that cannot be read", () => {
  it("says so when there is no text", () => {
    expect(failure(() => read(pptx([{ xml: "<p:pic/>" }])))).toBe("document_no_text");
    expect(failure(() => read(pptx([])))).toBe("document_no_text");
    expect(failure(() => read(pptx([{ xml: shape("title", para("x")), hidden: true }])))).toBe("document_no_text");
  });

  it("recognises damaged files and other zips", () => {
    const whole = samplePptx();
    expect(failure(() => read(whole.slice(0, whole.length - 40)))).toBe("document_broken");
    expect(failure(() => read(new TextEncoder().encode("sunu değil")))).toBe("document_broken");
    expect(failure(() => read(pack({ "_rels/.rels": rels([["rId1", "officeDocument", "word/document.xml"]]), "word/document.xml": "<w:document/>" })))).toBe("document_broken");
  });

  it("tells an old .ppt from a password", () => {
    const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    expect(failure(() => read(new Uint8Array([...ole, 1, 2, 3])))).toBe("document_legacy_ppt");
    const name = [..."EncryptedPackage"].flatMap((letter) => [letter.charCodeAt(0), 0]);
    expect(failure(() => read(new Uint8Array([...ole, 69, 0, 1, ...name])))).toBe("document_password");
  });

  it("stops at the limits for entries, unpacked size and text", () => {
    const deck = pptx([{ xml: shape("title", para("a".repeat(50_000))) }, { xml: shape("title", para("b".repeat(50_000))) }]);
    expect(failure(() => read(deck, { ...DOCUMENT_LIMITS, maxEntries: 3 }))).toBe("document_too_large");
    expect(failure(() => read(deck, { ...DOCUMENT_LIMITS, maxEntryBytes: 40_000 }))).toBe("document_too_large");
    expect(failure(() => read(deck, { ...DOCUMENT_LIMITS, maxTotalBytes: 80_000 }))).toBe("document_too_large");
    expect(failure(() => read(deck, { ...DOCUMENT_LIMITS, maxOutputChars: 80_000 }))).toBe("document_too_large");
  });
});
