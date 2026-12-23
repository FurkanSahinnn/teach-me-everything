import { describe, expect, it } from "vitest";
import { pack } from "./fixtures.test-helpers";
import { openZip } from "./zip";
import { decompressZstd } from "./zstd";
import { zstd } from "./fixtures.test-helpers";

const zeros = new Uint8Array(3_000_000);

describe("openZip", () => {
  it("lists and unpacks entries", () => {
    const zip = openZip(pack({ a: "merhaba", b: zeros }), { maxEntries: 10 });
    expect([...zip.names]).toEqual(["a", "b"]);
    expect(new TextDecoder().decode(zip.read("a", 100))).toBe("merhaba");
    expect(zip.read("b", 4_000_000)).toHaveLength(zeros.length);
  });

  it("stops while unpacking, whatever size the header claims", () => {
    const bytes = pack({ b: zeros });
    // Lie about the unpacked size in the central directory and the local header.
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    for (let at = 0; at + 4 <= bytes.length; at += 1) {
      const signature = view.getUint32(at, true);
      if (signature === 0x02014b50) view.setUint32(at + 24, 10, true);
      if (signature === 0x04034b50) view.setUint32(at + 22, 10, true);
    }
    expect(() => openZip(bytes, { maxEntries: 10 }).read("b", 1_000_000)).toThrow(expect.objectContaining({ code: "too_large" }));
  });

  it("refuses too many entries, broken files and passwords", () => {
    expect(() => openZip(pack({ a: "1", b: "2", c: "3" }), { maxEntries: 2 })).toThrow(expect.objectContaining({ code: "too_many" }));
    expect(() => openZip(new TextEncoder().encode("bu bir zip değil, sadece düz metin"), { maxEntries: 2 })).toThrow(expect.objectContaining({ code: "broken" }));
    const whole = pack({ a: zeros });
    expect(() => openZip(whole.slice(0, whole.length - 30), { maxEntries: 2 })).toThrow(expect.objectContaining({ code: "broken" }));

    const locked = pack({ a: "1" });
    const view = new DataView(locked.buffer, locked.byteOffset);
    for (let at = 0; at + 4 <= locked.length; at += 1) {
      if (view.getUint32(at, true) === 0x02014b50) view.setUint16(at + 8, 1, true);
    }
    expect(() => openZip(locked, { maxEntries: 2 }).read("a", 100)).toThrow(expect.objectContaining({ code: "encrypted" }));
  });
});

describe("decompressZstd", () => {
  it("unpacks and stops at the limit", () => {
    expect(decompressZstd(zstd(zeros), 4_000_000)).toHaveLength(zeros.length);
    expect(() => decompressZstd(zstd(zeros), 1_000_000)).toThrow(expect.objectContaining({ code: "too_large" }));
    expect(() => decompressZstd(new Uint8Array([1, 2, 3, 4, 5, 6]), 100)).toThrow(expect.objectContaining({ code: "broken" }));
  });
});

describe("decompressZstd frames", () => {
  it("accepts exactly one frame", () => {
    const one = zstd(new Uint8Array(100));
    const two = new Uint8Array(one.length * 2);
    two.set(one);
    two.set(one, one.length);
    expect(() => decompressZstd(two, 1000)).toThrow(expect.objectContaining({ code: "broken" }));
    // A second frame asking for a huge window must never reach the decoder.
    const greedy = new Uint8Array([...one, 0x28, 0xb5, 0x2f, 0xfd, 0x00, 0xa0, 1, 0, 0, 0]);
    expect(() => decompressZstd(greedy, 1000)).toThrow(expect.objectContaining({ code: "broken" }));
    expect(decompressZstd(zstd(zeros), 4_000_000)).toHaveLength(zeros.length);
  });
});
