// Builds real .pptx and .epub archives for the tests. Not imported by the app.
import { strToU8, zipSync } from "fflate";

export function pack(files: Record<string, string | Uint8Array>): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync(Object.fromEntries(
    Object.entries(files).map(([name, value]) => [name, typeof value === "string" ? strToU8(value) : value]),
  )));
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;

export const rels = (items: [id: string, type: string, target: string][]): string =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;

export const para = (text: string, props = ""): string => `<a:p>${props}<a:r><a:rPr lang="tr-TR"/><a:t>${text}</a:t></a:r></a:p>`;
export const shape = (type: string | null, body: string): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr>${type === null ? "" : `<p:ph${type ? ` type="${type}"` : ""}/>`}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${body}</p:txBody></p:sp>`;

export type SlideFixture = { xml: string; hidden?: boolean; notes?: string; rels?: [string, string, string][] };

/** Slide files are numbered backwards, so file name order is never slide order. */
export function pptx(slides: SlideFixture[], extra: Record<string, string> = {}, attributes = ""): Uint8Array<ArrayBuffer> {
  const files: Record<string, string> = {
    "[Content_Types].xml": `${XML}<Types/>`,
    "_rels/.rels": rels([["rId1", "officeDocument", "ppt/presentation.xml"]]),
    "ppt/presentation.xml": `${XML}<p:presentation ${NS}${attributes}><p:sldIdLst>${slides
      .map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 10}"/>`).join("")}</p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": rels(slides.map((_, index) => [`rId${index + 10}`, "slide", `slides/slide${slides.length - index}.xml`])),
    ...extra,
  };
  slides.forEach((slide, index) => {
    const number = slides.length - index;
    files[`ppt/slides/slide${number}.xml`] =
      `${XML}<p:sld ${NS}${slide.hidden ? ' show="0"' : ""}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${slide.xml}</p:spTree></p:cSld></p:sld>`;
    files[`ppt/slides/_rels/slide${number}.xml.rels`] = rels([
      ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
      ...(slide.notes ? [["rId2", "notesSlide", `../notesSlides/notesSlide${number}.xml`] as [string, string, string]] : []),
      ...(slide.rels ?? []),
    ]);
    if (slide.notes) {
      files[`ppt/notesSlides/notesSlide${number}.xml`] =
        `${XML}<p:notes ${NS}><p:cSld><p:spTree>${shape("sldImg", "")}${shape("body", slide.notes)}${shape("sldNum", para("7"))}</p:spTree></p:cSld></p:notes>`;
    }
  });
  return pack(files);
}

export const chapter = (body: string, title = "Kitap"): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title><style>p > a { color: red }</style></head><body>${body}</body></html>`;

export type EpubFixture = {
  /** Manifest items: id → [href, media type, extra attributes]. */
  items: Record<string, [href: string, type?: string | undefined, attributes?: string]>;
  spine: string;
  metadata?: string;
  guide?: string;
  /** Entries relative to the folder of the package file. */
  files: Record<string, string>;
  root?: Record<string, string>;
  folder?: string;
};

export function epub({ items, spine, metadata = "", guide = "", files, root = {}, folder = "OEBPS/" }: EpubFixture): Uint8Array<ArrayBuffer> {
  return pack({
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="${folder}content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    [`${folder}content.opf`]: `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${metadata}</metadata><manifest>${Object.entries(items)
      .map(([id, [href, type = "application/xhtml+xml", attributes = ""]]) => `<item id="${id}" href="${href}" media-type="${type}" ${attributes}/>`).join("")}</manifest>${spine}${guide}</package>`,
    ...Object.fromEntries(Object.entries(files).map(([name, value]) => [folder + name, value])),
    ...root,
  });
}

/** Minimal valid files for tests that only need something readable. */
export const samplePptx = (): Uint8Array<ArrayBuffer> => pptx([{ xml: shape("title", para("Hücre")) + shape("", para("Zar") + para("Çekirdek")) }]);
export const sampleEpub = (): Uint8Array<ArrayBuffer> => epub({
  metadata: "<dc:title>Işığın Öyküsü</dc:title><dc:creator>Ayşe Yılmaz</dc:creator><dc:language>tr</dc:language>",
  items: { c1: ["c1.xhtml"] },
  spine: '<spine><itemref idref="c1"/></spine>',
  files: { "c1.xhtml": chapter("<h1>Giriş</h1><p>Işık hem dalga hem parçacıktır.</p>") },
});
