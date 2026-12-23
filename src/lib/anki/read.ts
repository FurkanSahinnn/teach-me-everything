/** Entry point of the import: file bytes in, cards out. */
import { readCollection } from "./collection";
import { loadSql as defaultLoadSql, type LoadSql } from "./sql";
import { readAnkiText } from "./text";
import { ANKI_LIMITS, AnkiError, type AnkiLimits, type MediaLabels, type ReadResult } from "./types";
import { openZip } from "./zip";
import { decompressZstd } from "./zstd";

export type ReadOptions = {
  labels?: MediaLabels;
  loadSql?: LoadSql;
  limits?: Partial<AnkiLimits>;
};

export async function readAnkiFile(
  bytes: Uint8Array,
  fileName: string,
  { labels = { image: "görsel", sound: "ses" }, loadSql = defaultLoadSql, limits: patch = {} }: ReadOptions = {},
): Promise<ReadResult> {
  const limits = { ...ANKI_LIMITS, ...patch };
  if (bytes.length > limits.maxFileBytes) throw new AnkiError("too_large");
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";

  if (extension === "txt" || extension === "csv" || extension === "tsv") {
    return readAnkiText(new TextDecoder().decode(bytes), fileName, { ...limits, labels });
  }
  if (extension !== "apkg" && extension !== "colpkg") throw new AnkiError("unsupported");

  const zip = openZip(bytes, { maxEntries: limits.maxEntries });
  // Newest first: in new packages the older file only says "please update".
  const name = ["collection.anki21b", "collection.anki21", "collection.anki2"].find((entry) => zip.names.has(entry));
  if (!name) throw new AnkiError("no_collection");
  let database = zip.read(name, limits.maxCollectionBytes);
  if (name.endsWith("b")) database = decompressZstd(database, limits.maxCollectionBytes);
  return readCollection(await loadSql(), database, limits, labels);
}
