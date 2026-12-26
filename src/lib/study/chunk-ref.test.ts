import { describe, expect, it } from "vitest";
import { linkToChunks, resolveChunkRef } from "./chunk-ref";

const chunks = [
  { id: "ck_a", index: 0, section: "Giriş" },
  { id: "ck_b", index: 3, section: "Yöntem" },
];

describe("resolveChunkRef", () => {
  it("accepts a stored id and the number the model copies from the prompt", () => {
    expect(resolveChunkRef("ck_a", chunks)?.id).toBe("ck_a");
    for (const ref of ["#3", "3", " chunk #3 ", "#3 · Yöntem", "# 3, #0"]) {
      expect(resolveChunkRef(ref, chunks)?.id, ref).toBe("ck_b");
    }
  });

  it("refuses a missing number, plain text and a number several sources share", () => {
    for (const ref of [undefined, "", "#7", "Bölüm 3", "ck_gone3"]) {
      expect(resolveChunkRef(ref, chunks), String(ref)).toBeUndefined();
    }
    expect(resolveChunkRef("#3", [...chunks, { id: "ck_c", index: 3 }])).toBeUndefined();
  });
});

describe("linkToChunks", () => {
  it("stores the real id, adds a missing section and drops an unusable number", () => {
    expect(linkToChunks([
      { q: "1", sourceChunkId: "#3" },
      { q: "2", sourceChunkId: "#0", sourceSection: "Modelin başlığı" },
      { q: "3", sourceChunkId: "#9", sourceSection: "Ek" },
      { q: "4" },
    ], chunks)).toEqual([
      { q: "1", sourceChunkId: "ck_b", sourceSection: "Yöntem" },
      { q: "2", sourceChunkId: "ck_a", sourceSection: "Modelin başlığı" },
      { q: "3", sourceSection: "Ek" },
      { q: "4" },
    ]);
  });
});
