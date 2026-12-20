import { describe, expect, it } from "vitest";
import { FOLDER_TOKEN_CAP, UNKNOWN_WINDOW_TOKENS, folderTokenLimit, selectionTokens, summarizeSelection } from "./budget";

describe("folderTokenLimit", () => {
  it("allows half of a known context window", () => {
    expect(folderTokenLimit("gpt-4o")).toBe(64_000);
  });

  it("caps large windows so one generation stays affordable", () => {
    expect(folderTokenLimit("gemini-3-pro")).toBe(FOLDER_TOKEN_CAP);
  });

  it("uses a conservative limit when the model's window is unknown", () => {
    expect(folderTokenLimit("llama3:8b-local")).toBe(UNKNOWN_WINDOW_TOKENS);
  });
});

describe("summarizeSelection", () => {
  const passage = { id: "x", path: "p", line: 0, text: "t" };
  const notes = [
    { id: "a", path: "a.md", title: "a", tokens: 40, passages: [passage, passage] },
    { id: "b", path: "b.md", title: "b", tokens: 30, passages: [passage] },
    { id: "huge", path: "huge.md", title: "huge", tokens: 500, passages: [passage] },
  ];

  it("counts the eligible notes the user did not uncheck", () => {
    const summary = summarizeSelection(notes, new Set(["b"]), 100);
    expect(summary.chosen.map((n) => n.id)).toEqual(["a"]);
    expect(summary).toMatchObject({ tokens: 40, passages: 2, overBudget: false });
  });

  it("never picks a note larger than the limit on its own", () => {
    expect(summarizeSelection(notes, new Set(), 100).chosen.map((n) => n.id)).toEqual(["a", "b"]);
  });

  it("reports the selection as over budget instead of trimming it", () => {
    const summary = summarizeSelection(notes, new Set(), 60);
    expect(summary.chosen.map((n) => n.id)).toEqual(["a", "b"]);
    expect(summary).toMatchObject({ tokens: 70, overBudget: true });
  });
});

describe("selectionTokens", () => {
  it("adds up the selected notes only", () => {
    const notes = [
      { id: "a", tokens: 100 },
      { id: "b", tokens: 50 },
      { id: "c", tokens: 7 },
    ];
    expect(selectionTokens(notes, new Set(["a", "c"]))).toBe(107);
  });
});
