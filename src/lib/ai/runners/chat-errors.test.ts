import { describe, expect, it } from "vitest";
import { friendlyChatError } from "./chat-errors";

const en = (_tr: string, english: string): string => english;
const tr = (turkish: string): string => turkish;

describe("friendlyChatError", () => {
  it.each(["overloaded", "forbidden", "billing", "not_found", "request_too_large", "incomplete_stream"])(
    "has its own TR and EN message for %s",
    (code) => {
      expect(friendlyChatError(code, "raw", en)).not.toBe("raw");
      expect(friendlyChatError(code, "raw", tr)).not.toBe("raw");
      expect(friendlyChatError(code, "raw", tr)).not.toBe(friendlyChatError(code, "raw", en));
    },
  );

  it("does not claim the partial answer is kept when a retry is cut off", () => {
    expect(friendlyChatError("incomplete_stream", "raw", en, { keptPrevious: true })).toContain("previous answer is kept");
    expect(friendlyChatError("incomplete_stream", "raw", tr, { keptPrevious: true })).toContain("Önceki yanıt korundu");
  });

  it("never shows a key the provider quoted back", () => {
    const upstreamDetail = "Incorrect API key provided: sk-proj-abcdef1234567890";
    expect(friendlyChatError("unauthorized", "raw", en, { upstreamDetail })).not.toContain("abcdef");
    expect(friendlyChatError("something_else", upstreamDetail, en)).not.toContain("abcdef");
  });

  it("falls back to the raw text for unknown codes", () => {
    expect(friendlyChatError("something_else", "raw", en)).toBe("raw");
  });
});
