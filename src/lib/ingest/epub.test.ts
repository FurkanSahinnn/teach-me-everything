import { describe, expect, it } from "vitest";
import { DOCUMENT_LIMITS, resolveArchivePath } from "./document-archive";
import { chapter, epub, pack, sampleEpub, type EpubFixture } from "./document-fixtures.test-helpers";
import { readEpub } from "./epub";

const failure = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
  return "read without an error";
};
const text = (book: EpubFixture): string => readEpub(epub(book)).chunks.map((c) => c.text).join("\n\n");
const spine = (...ids: string[]): string => `<spine>${ids.map((id) => `<itemref idref="${id}"/>`).join("")}</spine>`;

const nav = (links: string): string => chapter(`<nav epub:type="toc"><h1>İçindekiler</h1><ol>${links}</ol></nav><nav epub:type="landmarks"><ol><li><a href="metin/iki.xhtml">Yanlış</a></li></ol></nav>`);

describe("EPUB 3", () => {
  const book: EpubFixture = {
    metadata: "<dc:title>  Işığın\n Öyküsü </dc:title><dc:title>Alt başlık</dc:title><dc:creator>Ayşe Yılmaz</dc:creator><dc:creator>Can Öz</dc:creator><dc:language>tr</dc:language>",
    items: {
      nav: ["nav.xhtml", undefined, 'properties="nav"'],
      cover: ["kapak.xhtml"],
      bir: ["metin/b%C3%B6l%C3%BCm%201.xhtml"],
      iki: ["metin/iki.xhtml"],
      ek: ["metin/ek.xhtml"],
      img: ["resim.svg", "image/svg+xml"],
    },
    spine: '<spine><itemref idref="cover"/><itemref idref="nav"/><itemref idref="iki"/><itemref idref="bir"/><itemref idref="img"/><itemref idref="yok"/><itemref idref="ek" linear="no"/></spine>',
    files: {
      "nav.xhtml": nav('<li><a href="metin/iki.xhtml#b">Başlangıç</a></li><li><a href="metin/b%C3%B6l%C3%BCm%201.xhtml">Yanlış ad</a></li>'),
      "kapak.xhtml": chapter('<img src="kapak.jpg" alt="Kapak"/>'),
      "metin/bölüm 1.xhtml": chapter("<p>BÖLÜM 1</p><h2>Kırılma *</h2><p>Işık kırılır.</p>"),
      "metin/iki.xhtml": chapter("<p>BAŞLANGIÇ</p><p>İlk söz.</p>"),
      "metin/ek.xhtml": chapter("<p>Dipnot</p>"),
    },
  };

  it("reads chapters in spine order, without cover, contents page and extras", () => {
    const { chunks } = readEpub(epub(book));
    expect(chunks.map((c) => [c.index, c.section, c.text])).toEqual([
      [0, "Başlangıç", "# Başlangıç\n\nİlk söz."],
      [1, "Kırılma *", "BÖLÜM 1\n\n## Kırılma *\n\nIşık kırılır."],
    ]);
  });

  it("gives no page numbers, because an e-book has none", () => {
    expect(readEpub(epub(book)).chunks.every((c) => c.page === undefined)).toBe(true);
  });

  it("takes title, authors and language from the metadata, when they say something", () => {
    expect(readEpub(epub(book))).toMatchObject({ title: "Işığın Öyküsü", author: "Ayşe Yılmaz, Can Öz", language: "tr" });
    expect(Object.keys(readEpub(epub({ ...book, metadata: "<dc:title>Unknown</dc:title><dc:creator/>" })))).toEqual(["chunks"]);
  });

  it("tells repeated section names apart, because citations name the section", () => {
    const part = (title: string) => chapter(`<h1>${title}</h1><p>${"Cümle. ".repeat(400)}</p><h2>Özet</h2><p>${"Kısa. ".repeat(3_000)}</p>`);
    const { chunks } = readEpub(epub({
      items: { a: ["a.xhtml"], b: ["b.xhtml"], c: ["c.xhtml"], d: ["d.xhtml"] },
      spine: spine("a", "b", "c", "d"),
      files: { "a.xhtml": part("Işık"), "b.xhtml": part("Ses"), "c.xhtml": part("Ses"), "d.xhtml": chapter("<h1>Sözlük</h1><p>a</p>") },
    }));
    const sections = [...new Set(chunks.map((c) => c.section))];
    expect(sections).toEqual(["Işık", "Özet (Işık)", "Ses", "Özet (Ses)", "Ses (2)", "Özet (Ses) (2)", "Sözlük"]);
    // A long section is still one section.
    expect(chunks.filter((c) => c.section === "Özet (Işık)").length).toBeGreaterThan(1);
  });

  it("continues the previous chapter in a file without a title", () => {
    const { chunks } = readEpub(epub({
      items: { a: ["a.xhtml"], b: ["b.xhtml"] },
      spine: spine("a", "b"),
      files: { "a.xhtml": chapter(`<h1>Uzun</h1><p>${"Cümle. ".repeat(900)}</p>`), "b.xhtml": chapter(`<p>${"Devam. ".repeat(900)}</p>`) },
    }));
    expect(chunks.length).toBeGreaterThan(1);
    expect(new Set(chunks.map((c) => c.section))).toEqual(new Set(["Uzun"]));
  });

  it("reads a book whose files are all marked as extras", () => {
    expect(text({ ...book, spine: '<spine><itemref idref="ek" linear="no"/></spine>' })).toContain("Dipnot");
  });
});

describe("EPUB 2", () => {
  const ncx = '<ncx><navMap><navPoint id="1"><navLabel><text>Birinci Kısım</text></navLabel><content src="Text/a.html"/><navPoint id="2"><navLabel><text>Rüzgâr</text></navLabel><content src="Text/b.html#x"/></navPoint></navPoint></navMap></ncx>';
  const book: EpubFixture = {
    folder: "",
    items: { ncx: ["toc.ncx", "application/x-dtbncx+xml"], c: ["Text/cover.html"], a: ["Text/a.html", "text/html"], b: ["Text/B.html"], t: ["Text/toc.html"] },
    spine: '<spine toc="ncx"><itemref idref="c"/><itemref idref="t"/><itemref idref="a"/><itemref idref="b"/></spine>',
    guide: '<guide><reference type="cover" href="Text/cover.html"/><reference type="toc" href="Text/toc.html#top"/></guide>',
    files: {
      "toc.ncx": ncx,
      "Text/cover.html": chapter("<p>Kapak yazısı</p>"),
      "Text/toc.html": chapter("<p>İçindekiler</p>"),
      "Text/a.html": chapter("<p>Caf&eacute;&nbsp;&mdash; bir</p>"),
      "Text/b.html": chapter("<p>iki</p>"),
    },
  };

  it("names chapters from the ncx and leaves out cover and contents", () => {
    expect(text(book)).toBe("# Birinci Kısım\n\nCafé — bir\n\n# Rüzgâr\n\niki");
  });
});

describe("files that cannot be read", () => {
  const encryption = (items: [algorithm: string, uri: string][]) => `<encryption>${items
    .map(([algorithm, uri]) => `<enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData>`).join("")}</encryption>`;
  const withEncryption = (...items: [string, string][]): Uint8Array => epub({
    items: { a: ["a b.xhtml"] },
    spine: spine("a"),
    files: { "a b.xhtml": chapter("<p>metin</p>") },
    root: { "META-INF/encryption.xml": encryption(items) },
  });
  const aes = "http://www.w3.org/2001/04/xmlenc#aes128-cbc";

  it("recognises copy protection, but not scrambled fonts or encrypted extras", () => {
    expect(failure(() => readEpub(withEncryption([aes, "OEBPS/a%20b.xhtml"])))).toBe("document_drm");
    expect(failure(() => readEpub(withEncryption([aes, "OEBPS/content.opf"])))).toBe("document_drm");
    expect(readEpub(withEncryption(["http://www.idpf.org/2008/embedding", "OEBPS/f.otf"], ["http://ns.adobe.com/pdf/enc#RC", "OEBPS/g.otf"], [aes, "OEBPS/resim.jpg"])).chunks).toHaveLength(1);
  });

  it("says so when there is no text, or the archive is damaged or something else", () => {
    expect(failure(() => readEpub(epub({ items: { a: ["a.xhtml"] }, spine: spine("a"), files: { "a.xhtml": chapter("<img src='1.jpg'/>") } })))).toBe("document_no_text");
    expect(failure(() => readEpub(epub({ items: { a: ["a.xhtml"] }, spine: spine("a"), files: {} })))).toBe("document_broken");
    expect(failure(() => readEpub(pack({ "a.txt": "x" })))).toBe("document_broken");
    const whole = sampleEpub();
    expect(failure(() => readEpub(whole.slice(0, whole.length / 2)))).toBe("document_broken");
  });

  it("stops at the limits, also when one file is listed again and again", () => {
    const big = epub({ items: { a: ["a.xhtml"] }, spine: spine("a"), files: { "a.xhtml": chapter(`<p>${"0".repeat(200_000)}</p>`) } });
    expect(big.length).toBeLessThan(5_000);
    expect(failure(() => readEpub(big, { limits: { ...DOCUMENT_LIMITS, maxEntryBytes: 100_000 } }))).toBe("document_too_large");
    expect(readEpub(epub({ items: { a: ["a.xhtml"] }, spine: spine("a", "a", "a"), files: { "a.xhtml": chapter("<p>bir kez</p>") } })).chunks).toHaveLength(1);
  });
});

describe("resolveArchivePath", () => {
  it("resolves against the folder and never leaves the archive", () => {
    expect(resolveArchivePath("OEBPS/content.opf", "metin/a%20b.xhtml#x")).toBe("OEBPS/metin/a b.xhtml");
    expect(resolveArchivePath("OEBPS/metin/a.xhtml", "../../../../etc/passwd")).toBe("etc/passwd");
    expect(resolveArchivePath("a/b.xml", "/ppt/slides/./s.xml")).toBe("ppt/slides/s.xml");
    expect(resolveArchivePath("a/b.xml", "50%.xml")).toBe("a/50%.xml");
  });
});
