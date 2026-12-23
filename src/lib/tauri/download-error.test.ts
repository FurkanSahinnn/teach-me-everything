import { describe, expect, it } from "vitest";
import { downloadErrorText } from "./download-error";

const tr = (text: string): string => text;

describe("downloadErrorText", () => {
  it("explains a download that is already running in the UI language", () => {
    expect(downloadErrorText("already_downloading", tr)).toContain("şu anda indiriliyor");
  });

  it("passes other reasons through, thrown or rejected as a bare string", () => {
    expect(downloadErrorText("disk full", tr)).toBe("disk full");
    expect(downloadErrorText(new Error("HTTP 404"), tr)).toBe("HTTP 404");
  });
});
