// Opens the zip behind a .pptx or .epub. The file is untrusted: what it unpacks
// to is bounded while unpacking, and entry names are only ever used as map keys,
// never as paths on disk.

import { AnkiError } from "@/lib/anki/types";
import { openZip } from "@/lib/anki/zip";
import { DocumentError } from "./document-error";
import { decodeXml, parseXml, type XmlNode } from "./xml";

export const DOCUMENT_LIMITS = {
  maxEntries: 20_000,
  /** One XML part. A whole novel in a single file is about 3 MB. */
  maxEntryBytes: 25_000_000,
  /** All XML parts that get read. Images and media are never unpacked. */
  maxTotalBytes: 150_000_000,
  /** Extracted text, roughly fifteen long books. */
  maxOutputChars: 10_000_000,
};

export type DocumentArchive = {
  /** The parsed part, or undefined when the archive has no such entry. */
  xml: (path: string, options?: { html?: boolean }) => XmlNode | undefined;
};

export function openDocumentArchive(bytes: Uint8Array, limits: typeof DOCUMENT_LIMITS = DOCUMENT_LIMITS): DocumentArchive {
  // Not a zip but an OLE file: an old .ppt, or a .pptx encrypted with a password.
  if ([0xd0, 0xcf, 0x11, 0xe0].every((byte, index) => bytes[index] === byte)) {
    throw new DocumentError(hasUtf16Name(bytes, "EncryptedPackage") ? "document_password" : "document_legacy_ppt");
  }
  const zip = translate(() => openZip(bytes, { maxEntries: limits.maxEntries }));
  // Zip tools disagree about case, separators and how accented names are composed.
  const names = new Map<string, string>();
  for (const name of zip.names) names.set(looseKey(name), name);
  let left = limits.maxTotalBytes;

  return {
    xml(path, options) {
      const name = zip.names.has(path) ? path : names.get(looseKey(path));
      if (name === undefined) return undefined;
      const data = translate(() => zip.read(name, Math.min(limits.maxEntryBytes, left)));
      left -= data.length;
      return parseXml(decodeXml(data), options);
    },
  };
}

export const looseKey = (path: string): string => path.replaceAll("\\", "/").replace(/^\/+/, "").normalize("NFC").toLowerCase();

/** Resolves a reference found in the entry `from`. `..` cannot climb out of the archive. */
export function resolveArchivePath(from: string, reference: string): string {
  const target = reference.replace(/[#?][^]*$/, "");
  const parts = target.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  const path = parts.join("/");
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function translate<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (!(error instanceof AnkiError)) throw error;
    if (error.code === "encrypted") throw new DocumentError("document_password");
    throw new DocumentError(error.code === "too_large" || error.code === "too_many" ? "document_too_large" : "document_broken");
  }
}

function hasUtf16Name(bytes: Uint8Array, name: string): boolean {
  const wanted = [...name].flatMap((letter) => [letter.charCodeAt(0), 0]);
  for (let at = bytes.indexOf(wanted[0]!); at >= 0; at = bytes.indexOf(wanted[0]!, at + 1)) {
    if (wanted.every((byte, index) => bytes[at + index] === byte)) return true;
  }
  return false;
}
