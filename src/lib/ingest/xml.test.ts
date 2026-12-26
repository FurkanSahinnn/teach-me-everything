import { describe, expect, it } from "vitest";
import { child, decodeXml, descendants, parseXml, textOf } from "./xml";

describe("parseXml", () => {
  it("reads elements, attributes, CDATA and entities", () => {
    const root = parseXml(`<?xml version="1.0"?><!-- <x/> --><p:a id="1" r:id='rId2' t="a &gt; b"><b>Işık &amp; &#x11F;&#287;</b><![CDATA[<c>&amp;]]><d/></p:a>`);
    const a = child(root, "a")!;
    expect({ ...a.attrs }).toEqual({ id: "1", "r:id": "rId2", t: "a > b" });
    expect(textOf(a)).toBe("Işık & ğğ<c>&amp;");
    expect(a.children).toHaveLength(3);
  });

  it("never expands entities a document declares, internal or external", () => {
    const root = parseXml('<!DOCTYPE a [<!ENTITY x "patla"><!ENTITY dosya SYSTEM "file:///etc/passwd">]><a>&x;&dosya;&x;</a>');
    expect(textOf(root)).toBe("&x;&dosya;&x;");
  });

  it("copes with tag soup", () => {
    const root = parseXml('<div><p class=a disabled>1 < 2<br>x</i></div><p>son</p><script>if (a<b) "<p>"</script>&nbsp;&eacute;&hellip;&yok;', { html: true });
    expect(root.children.map((item) => (typeof item === "string" ? item : item.name))).toEqual(["div", "p", "script", "\u00a0é…&yok;"]);
    expect(textOf(child(root, "div")!)).toBe("1 < 2x");
    expect(descendants(root, "script")[0]?.children).toEqual([]);
  });

  it("closes paragraphs, items and cells that a book leaves open", () => {
    const names = (source: string, inside: string) =>
      child(parseXml(source, { html: true }), inside)!.children.map((item) => (typeof item === "string" ? item : textOf(item)));
    expect(names(`<body>${"<p>a".repeat(1_000)}</body>`, "body")).toHaveLength(1_000);
    expect(names("<ul><li>a<ul><li>b<li>c</ul><li>d</ul>", "ul")).toEqual(["abc", "d"]);
    expect(names("<table><tr><td>a<td>b<tr><td>c</table>", "table")).toEqual(["ab", "c"]);
    expect(names("<dl><dt>a<dd>b<dt>c</dl>", "dl")).toEqual(["a", "b", "c"]);
    expect(names("<body><p>a<b>b<h2>c</h2>d</body>", "body")).toEqual(["ab", "c", "d"]);
    expect(names("<body><p>a<video><p>x</p></video>b</p></body>", "body")).toEqual(["axb"]);
  });

  it("keeps the text of a book nested too deeply", () => {
    expect(textOf(parseXml(`${"<div>a".repeat(1_000)}son`, { html: true }))).toBe(`${"a".repeat(1_000)}son`);
    const body = child(parseXml(`<body>${'<a name="x">'.repeat(500)}<p>bir</p><p>iki</p></body>`, { html: true }), "body")!;
    expect(descendants(body, "p").map(textOf)).toEqual(["bir", "iki"]);
  });

  it("keeps Office elements named like void HTML elements open", () => {
    expect(textOf(child(parseXml("<br><x>a</x></br>"), "br")!)).toBe("a");
  });

  it("gives up on absurd nesting instead of overflowing the stack", () => {
    expect(() => parseXml("<a>".repeat(100_000))).toThrow(expect.objectContaining({ code: "document_broken" }));
  });

  it("stays fast on hostile input", () => {
    const started = performance.now();
    for (const piece of ["<!x>", "<a b=\"", "<a ", "&", "</a>", "<a/ ", "<!--"]) parseXml(piece.repeat(100_000 / piece.length));
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("decodeXml", () => {
  it("uses the declared encoding, a byte order mark, or UTF-8", () => {
    const latin5 = new Uint8Array([...'<?xml version="1.0" encoding="ISO-8859-9"?><a>'].map((c) => c.charCodeAt(0)).concat(0xfd, 0xfe, 0xf0));
    expect(decodeXml(latin5)).toMatch(/<a>ışğ$/);
    expect(decodeXml(new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x31, 0x01]))).toBe("<ı");
    expect(decodeXml(new TextEncoder().encode('<?xml version="1.0" encoding="yok-1"?>ğ'))).toMatch(/ğ$/);
  });
});
