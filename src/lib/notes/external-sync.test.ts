import { describe, expect, it } from "vitest";
import { docChanges, mergeExternalEdit } from "./external-sync";

function apply(doc: string, changes: ReturnType<typeof docChanges>): string {
  let out = "";
  let at = 0;
  for (const c of changes) {
    out += doc.slice(at, c.from) + c.insert;
    at = c.to;
  }
  return out + doc.slice(at);
}

describe("docChanges", () => {
  it("touches only the text that differs, in every changed place", () => {
    const current = "# Old\n\nbody\n\nsee [[x]]\n";
    const next = "# New\n\nbody\n\nsee [[y]]\n";
    const changes = docChanges(current, next);
    expect(apply(current, changes)).toBe(next);
    expect(changes.map((c) => c.insert)).toEqual(["New", "y"]);
  });
});

describe("mergeExternalEdit", () => {
  it("keeps the typing and applies an external change made elsewhere", () => {
    expect(mergeExternalEdit("# A\n\nbody\n", "# A\n\nbody\nmore", "# B\n\nbody\n")).toEqual({
      text: "# B\n\nbody\nmore",
      conflict: false,
    });
  });

  it("applies a rename when the user is typing right under an unterminated heading", () => {
    expect(mergeExternalEdit("# A", "# A\ntyped", "# B")).toEqual({ text: "# B\ntyped", conflict: false });
  });

  it("keeps the typing and reports a conflict when both sides changed the same line", () => {
    expect(mergeExternalEdit("# A\n\nline\n", "# A\n\nline mine\n", "# A\n\nline theirs\n")).toEqual({
      text: "# A\n\nline mine\n",
      conflict: true,
    });
  });

  it("applies the new title even when the body conflicts", () => {
    expect(mergeExternalEdit("# A\nline", "# A\nline mine", "# B\nline theirs")).toEqual({
      text: "# B\nline mine",
      conflict: true,
    });
  });
});
