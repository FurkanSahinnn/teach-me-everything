/**
 * Reads a zip from untrusted input. Sizes are counted while unpacking (the
 * header's figure is not trusted) and entry names are only used as map keys,
 * never as paths.
 */
import { Inflate } from "fflate";
import { AnkiError } from "./types";

type Entry = { flags: number; method: number; compressedSize: number; offset: number };

export type Zip = {
  names: ReadonlySet<string>;
  read: (name: string, maxBytes: number) => Uint8Array;
};

const EOCD = 0x06054b50;
const INPUT_CHUNK = 16_384;

export function openZip(bytes: Uint8Array, { maxEntries }: { maxEntries: number }): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number): number => view.getUint16(at, true);
  const u32 = (at: number): number => view.getUint32(at, true);
  const u64 = (at: number): number => Number(view.getBigUint64(at, true));
  const entries = new Map<string, Entry>();
  try {
    let end = bytes.length - 22;
    while (end >= 0 && end > bytes.length - 22 - 65_536 && u32(end) !== EOCD) end -= 1;
    if (end < 0 || u32(end) !== EOCD) throw new AnkiError("broken");
    let count = u16(end + 10);
    let at = u32(end + 16);
    if (count === 0xffff || at === 0xffffffff) {
      const record = u64(end - 20 + 8);
      if (u32(end - 20) !== 0x07064b50 || u32(record) !== 0x06064b50) throw new AnkiError("broken");
      count = u64(record + 32);
      at = u64(record + 48);
    }
    if (count > maxEntries) throw new AnkiError("too_many");
    const decoder = new TextDecoder();
    for (let index = 0; index < count; index += 1) {
      if (u32(at) !== 0x02014b50) throw new AnkiError("broken");
      const nameLength = u16(at + 28);
      const extraLength = u16(at + 30);
      let compressedSize = u32(at + 20);
      const size = u32(at + 24);
      let offset = u32(at + 42);
      // Zip64: values that do not fit sit in extra field 1, in this order.
      for (let extra = at + 46 + nameLength; extra + 4 <= at + 46 + nameLength + extraLength; extra += 4 + u16(extra + 2)) {
        if (u16(extra) !== 1) continue;
        let next = extra + 4 + (size === 0xffffffff ? 8 : 0);
        if (compressedSize === 0xffffffff) {
          compressedSize = u64(next);
          next += 8;
        }
        if (offset === 0xffffffff) offset = u64(next);
      }
      const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      entries.set(name, { flags: u16(at + 8), method: u16(at + 10), compressedSize, offset });
      at += 46 + nameLength + extraLength + u16(at + 32);
    }
  } catch (error) {
    // A DataView read past the end means a cut-off file.
    throw error instanceof AnkiError ? error : new AnkiError("broken");
  }

  return {
    names: new Set(entries.keys()),
    read(name, maxBytes) {
      const entry = entries.get(name);
      if (!entry) throw new AnkiError("broken");
      if (entry.flags & 1) throw new AnkiError("encrypted");
      // 99 is WinZip's AES, which also means a password.
      if (entry.method === 99) throw new AnkiError("encrypted");
      try {
        if (u32(entry.offset) !== 0x04034b50) throw new AnkiError("broken");
        const start = entry.offset + 30 + u16(entry.offset + 26) + u16(entry.offset + 28);
        const stop = start + entry.compressedSize;
        if (stop > bytes.length) throw new AnkiError("broken");
        const data = bytes.subarray(start, stop);
        if (entry.method === 0) {
          if (data.length > maxBytes) throw new AnkiError("too_large");
          return data.slice();
        }
        if (entry.method !== 8) throw new AnkiError("broken");
        const collected = collector(maxBytes);
        const inflate = new Inflate((chunk) => collected.add(chunk));
        for (let from = 0; from < data.length; from += INPUT_CHUNK) {
          inflate.push(data.subarray(from, from + INPUT_CHUNK), from + INPUT_CHUNK >= data.length);
        }
        return collected.bytes();
      } catch (error) {
        throw error instanceof AnkiError ? error : new AnkiError("broken");
      }
    },
  };
}

/** Gathers unpacked chunks and gives up as soon as they pass the limit. */
export function collector(maxBytes: number): { add: (chunk: Uint8Array) => void; bytes: () => Uint8Array } {
  const chunks: Uint8Array[] = [];
  let total = 0;
  return {
    add(chunk) {
      total += chunk.length;
      if (total > maxBytes) throw new AnkiError("too_large");
      chunks.push(chunk.slice());
    },
    bytes() {
      const out = new Uint8Array(total);
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
      return out;
    },
  };
}
