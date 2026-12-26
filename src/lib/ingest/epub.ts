// Reads an EPUB 2 or 3 book in reading order, one chapter after another. Pure,
// so it runs in a worker and in tests.

import { chunkPages, type ChunkerOutput } from "./chunker";
import { DOCUMENT_LIMITS, looseKey, openDocumentArchive, resolveArchivePath, type DocumentArchive } from "./document-archive";
import { DocumentError } from "./document-error";
import { cleanText, heading, LINE_BREAK, plainHeading } from "./document-markdown";
import { xhtmlToMarkdown } from "./xhtml-markdown";
import { child, descendants, elements, textOf, type XmlNode } from "./xml";

export type EpubResult = {
  title?: string;
  author?: string;
  language?: string;
  chunks: ChunkerOutput;
};

type Item = { path: string; mediaType: string; properties: string[] };

/** Scrambled fonts are common in books that are otherwise free to read. */
const FONT_OBFUSCATION = new Set(["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"]);

export function readEpub(
  bytes: Uint8Array,
  { limits = DOCUMENT_LIMITS, onProgress }: {
    limits?: typeof DOCUMENT_LIMITS;
    onProgress?: ((fraction: number) => void) | undefined;
  } = {},
): EpubResult {
  const archive = openDocumentArchive(bytes, limits);
  const container = archive.xml("META-INF/container.xml");
  const rootfiles = container ? descendants(container, "rootfile") : [];
  const rootfile = rootfiles.find((item) => item.attrs["media-type"] === "application/oebps-package+xml") ?? rootfiles[0];
  const opfPath = resolveArchivePath("", rootfile?.attrs["full-path"] ?? "");
  const encrypted = encryptedPaths(archive);
  if (encrypted.has(looseKey(opfPath))) throw new DocumentError("document_drm");
  const pack = child(opfPath ? archive.xml(opfPath) : undefined, "package");
  const spine = child(pack, "spine");
  if (!pack || !spine) throw new DocumentError("document_broken");

  const manifest = new Map<string, Item>(elements(child(pack, "manifest") ?? pack, "item").map((item) => [item.attrs.id ?? "", {
    path: resolveArchivePath(opfPath, item.attrs.href ?? ""),
    mediaType: item.attrs["media-type"] ?? "",
    properties: (item.attrs.properties ?? "").split(/\s+/),
  }]));
  const documents = readingOrder(pack, spine, manifest, opfPath);
  // Only what would be read matters; some free books carry encrypted extras.
  if (documents.some((path) => encrypted.has(looseKey(path)))) throw new DocumentError("document_drm");

  const labels = chapterLabels(archive, spine, manifest);
  const chapters: { page: number; text: string }[][] = [];
  let length = 0;
  let found = 0;
  documents.forEach((path, index) => {
    onProgress?.(index / documents.length);
    const root = archive.xml(path, { html: true });
    if (!root) return;
    found += 1;
    const blocks = xhtmlToMarkdown(root);
    if (blocks.length === 0) return;
    const label = labels.get(looseKey(path));
    if (label && !blocks.some((block) => /^#{1,6} /.test(block))) {
      // The title may be there as an ordinary paragraph.
      if (plainKey(blocks[0]!) === plainKey(label)) blocks.shift();
      blocks.unshift(label);
    }
    const text = blocks.join("\n\n");
    length += text.length;
    if (length > limits.maxOutputChars) throw new DocumentError("document_too_large");
    // A file that does not open with a title continues the chapter before it.
    const page = { page: index + 1, text };
    const current = chapters[chapters.length - 1];
    if (current && !blocks.slice(0, 3).some((block) => /^#{1,6} /.test(block))) current.push(page);
    else chapters.push([page]);
  });
  if (documents.length > 0 && found === 0) throw new DocumentError("document_broken");

  // Chapters start a chunk of their own. A chapter number is no page number, so
  // `page` is dropped and the chapter title carried in `section` says where a passage is from.
  const chunks = chapters.flatMap((pages, chapter) =>
    chunkPages({ pages, format: "markdown" }).map((chunk) => {
      const headings = chunk.headings?.map(plainHeading);
      const section = chunk.section === undefined ? headings?.[0] : plainHeading(chunk.section);
      return { ...chunk, chapter, page: undefined, section, headings };
    }));
  if (chunks.length === 0) throw new DocumentError("document_no_text");

  return { ...metadata(child(pack, "metadata")), chunks: withUniqueSections(chunks) };
}

/**
 * Citations name a section, and "Summary" in every chapter would always lead to
 * the first one. A repeated name carries its chapter's title, or else a number.
 */
function withUniqueSections(chunks: (ChunkerOutput[number] & { chapter: number })[]): ChunkerOutput {
  // A long section fills several chunks in a row and stays one section.
  const starts = chunks.map(({ chapter, section }, i) => chunks[i - 1]?.chapter !== chapter || chunks[i - 1]?.section !== section);
  const uses = new Map<string | undefined, number>();
  chunks.forEach(({ section }, i) => starts[i] && uses.set(section, (uses.get(section) ?? 0) + 1));
  const taken = new Set([...uses].filter(([, count]) => count === 1).map(([section]) => section));
  const titles = new Map<number, string | undefined>();
  let name: string | undefined;
  return chunks.map(({ chapter, ...chunk }, index) => {
    const { section } = chunk;
    if (!titles.has(chapter)) titles.set(chapter, chunk.headings?.[0] ?? section);
    if (starts[index]) {
      name = section;
      if (section && uses.get(section)! > 1) {
        const title = titles.get(chapter);
        const base = title && title !== section ? `${section} (${title})` : section;
        name = base;
        for (let n = 2; taken.has(name); n += 1) name = `${base} (${n})`;
        taken.add(name);
      }
    }
    return { ...chunk, index, section: name };
  });
}

function readingOrder(pack: XmlNode, spine: XmlNode, manifest: Map<string, Item>, opfPath: string): string[] {
  // EPUB 2 names its cover and contents pages here; their text is only links.
  const guide = child(pack, "guide");
  const extras = new Set((guide ? elements(guide, "reference") : [])
    .filter((item) => item.attrs.type === "cover" || item.attrs.type === "toc")
    .map((item) => looseKey(resolveArchivePath(opfPath, item.attrs.href ?? ""))));
  const entries = elements(spine, "itemref").flatMap((ref) => {
    const item = manifest.get(ref.attrs.idref ?? "");
    const readable = item && (/html/i.test(item.mediaType) || /\.x?html?$/i.test(item.path));
    return readable ? [{ item, linear: ref.attrs.linear !== "no" }] : [];
  });
  const main = entries.filter(({ item, linear }) => linear && !item.properties.includes("nav") && !extras.has(looseKey(item.path)));
  // Some small books mark everything as an extra; reading them beats refusing them.
  return [...new Set((main.length ? main : entries).map(({ item }) => item.path))];
}

/** File → heading made of its title in the table of contents (EPUB 3 nav, else EPUB 2 ncx). */
function chapterLabels(archive: DocumentArchive, spine: XmlNode, manifest: Map<string, Item>): Map<string, string> {
  const labels = new Map<string, string>();
  const add = (from: string, reference: string | undefined, text: string): void => {
    const key = looseKey(resolveArchivePath(from, reference ?? ""));
    const label = heading(1, cleanText(text));
    if (label && !labels.has(key)) labels.set(key, label);
  };
  const items = [...manifest.values()];
  const nav = items.find((item) => item.properties.includes("nav"));
  const navRoot = nav && archive.xml(nav.path, { html: true });
  for (const list of navRoot ? descendants(navRoot, "nav") : []) {
    if (!/\btoc\b/.test(list.attrs["epub:type"] ?? "toc")) continue;
    for (const link of descendants(list, "a")) add(nav!.path, link.attrs.href, textOf(link));
  }
  if (labels.size) return labels;
  const ncx = manifest.get(spine.attrs.toc ?? "") ?? items.find((item) => item.mediaType === "application/x-dtbncx+xml");
  const ncxRoot = ncx && archive.xml(ncx.path);
  for (const point of ncxRoot ? descendants(ncxRoot, "navPoint") : []) {
    const label = child(point, "navLabel");
    if (label) add(ncx!.path, child(point, "content")?.attrs.src, textOf(label));
  }
  return labels;
}

function encryptedPaths(archive: DocumentArchive): Set<string> {
  const root = archive.xml("META-INF/encryption.xml");
  return new Set((root ? descendants(root, "EncryptedData") : [])
    .filter((item) => !FONT_OBFUSCATION.has(child(item, "EncryptionMethod")?.attrs.Algorithm ?? ""))
    .flatMap((item) => descendants(item, "CipherReference"))
    .map((item) => looseKey(resolveArchivePath("", item.attrs.URI ?? ""))));
}

function metadata(node: XmlNode | undefined): Omit<EpubResult, "chunks"> {
  const values = (name: string): string[] => (node ? elements(node, name) : [])
    .map((item) => cleanText(textOf(item)).replaceAll(LINE_BREAK, " ").replace(/\s+/g, " ").trim().slice(0, 300))
    .filter((value) => value && !/^(?:unknown|untitled|bilinmiyor|isimsiz)$/i.test(value));
  const title = values("title")[0];
  const author = values("creator").slice(0, 5).join(", ");
  const language = values("language")[0];
  return { ...(title ? { title } : {}), ...(author ? { author } : {}), ...(language ? { language } : {}) };
}

const plainKey = (text: string): string => text.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
