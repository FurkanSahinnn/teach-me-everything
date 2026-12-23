import { Decompress } from "fzstd";
import { AnkiError } from "./types";
import { collector } from "./zip";

const INPUT_CHUNK = 65_536;
const MAX_WINDOW = 1 << 27;

/**
 * The decoder allocates what a frame header asks for, so the header is looked at
 * first. Anki writes one frame; anything after it is refused, which also keeps
 * a second, unchecked header away from the decoder.
 */
function checkFrame(data: Uint8Array, maxBytes: number): void {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 6 || view.getUint32(0, true) !== 0xfd2fb528) throw new AnkiError("broken");
  const descriptor = data[4]!;
  const single = (descriptor >> 5) & 1;
  const sizeBytes = [single, 2, 4, 8][descriptor >> 6]!;
  if (!single) {
    const window = data[5]!;
    if (2 ** (10 + (window >> 3)) * (1 + (window & 7) / 8) > MAX_WINDOW) throw new AnkiError("broken");
  }
  let at = 5 + (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3]!;
  if (sizeBytes) {
    let size = sizeBytes === 2 ? 256 : 0;
    for (let index = 0; index < sizeBytes; index += 1) size += (data[at + index] ?? 0) * 256 ** index;
    if (size > maxBytes) throw new AnkiError("too_large");
    at += sizeBytes;
  }
  let last = false;
  while (!last) {
    if (at + 3 > data.length) throw new AnkiError("broken");
    const header = data[at]! + data[at + 1]! * 256 + data[at + 2]! * 65_536;
    last = header % 2 === 1;
    // A run-length block (type 1) stores one byte, whatever size it stands for.
    at += 3 + ((header >> 1) % 4 === 1 ? 1 : header >> 3);
  }
  if (descriptor & 4) at += 4;
  if (at !== data.length) throw new AnkiError("broken");
}

export function decompressZstd(data: Uint8Array, maxBytes: number): Uint8Array {
  try {
    checkFrame(data, maxBytes);
    const collected = collector(maxBytes);
    const stream = new Decompress((chunk) => collected.add(chunk));
    for (let from = 0; from < data.length; from += INPUT_CHUNK) {
      stream.push(data.subarray(from, from + INPUT_CHUNK), from + INPUT_CHUNK >= data.length);
    }
    return collected.bytes();
  } catch (error) {
    throw error instanceof AnkiError ? error : new AnkiError("broken");
  }
}
