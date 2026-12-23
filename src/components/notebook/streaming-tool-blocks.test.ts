import { describe, expect, it } from "vitest";
import { hideStreamingToolBlocks } from "./streaming-tool-blocks";

const call = '```json\n{"tool": "search_sources", "args": {"query": "x"}}\n```';

describe("hideStreamingToolBlocks", () => {
  it("drops a finished tool block and keeps the prose", () => {
    expect(hideStreamingToolBlocks(`Looking.\n\n${call}`)).toBe("Looking.");
  });

  it.each(['```json', '```json\n{', '```json\n{"to', '```json\n{\n  "tool": "search_sources", "args": {'])(
    "holds back an unfinished tool block: %j",
    (partial) => {
      expect(hideStreamingToolBlocks(`Looking.\n\n${partial}`)).toBe("Looking.");
    },
  );

  it("leaves ordinary JSON blocks visible, finished or not", () => {
    for (const text of ['A:\n```json\n{"name": "a"}\n```\nB', 'A:\n```json\n{"na', 'A:\n```json\n[1,']) {
      expect(hideStreamingToolBlocks(text)).toBe(text);
    }
  });

  it("does not touch text without a block, including its whitespace", () => {
    expect(hideStreamingToolBlocks("Hello \n\n\n")).toBe("Hello \n\n\n");
  });
});
