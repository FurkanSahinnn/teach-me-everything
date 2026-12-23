import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import tr from "../../messages/tr.json";

// Users are students, not developers. Settings pages may keep a term once in
// brackets so an advanced user can recognise the setting.
const JARGON = /chunk|embed|retriev|ingest|binding|göm(?:ü|me|er|(?![a-zçğıöşü]))/i;
const BRACKETED = /\([^()]*\)/g;

function strings(value: unknown, path: string): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    strings(child, path ? `${path}.${key}` : key),
  );
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

// The texts of `pick("…", "…")` calls, with `${…}` placeholders (code names) removed.
function picked(source: string): string[] {
  const literal = /"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*'/.source;
  const call = new RegExp(`\\bpick\\(\\s*(${literal})\\s*,\\s*(${literal})`, "g");
  return [...source.matchAll(call)].flatMap((m) => [m[1]!, m[2]!].map((s) => s.replace(/\$\{[^}]*\}/g, "")));
}

describe("plain words in user-facing text", () => {
  it.each([["en", en], ["tr", tr]] as const)("messages/%s.json has no developer terms", (_locale, messages) => {
    const bad = strings(messages, "")
      // ICU placeholders such as {chunks} are variable names, not text.
      .filter(([, text]) => JARGON.test(text.replace(/\{[^}]*\}/g, "").replace(BRACKETED, "")));
    expect(bad).toEqual([]);
  });

  it("inline texts of the source, study and settings screens have none either", () => {
    const paths = [
      "src/app/w/[id]/page.tsx",
      "src/app/w/[id]/read/[sourceId]/page.tsx",
      "src/components/flashcards/GenerateBatchModal.tsx",
      "src/components/study/GenerateCurriculumModal.tsx",
      "src/components/study/RegenerateLessonModal.tsx",
      ...files("src/components/sources"),
      ...files("src/app/settings"),
      ...files("src/components/settings").filter((p) => !p.includes("BackupSection")),
    ];
    const bad = paths.flatMap((path) =>
      picked(readFileSync(path, "utf8"))
        .filter((text) => JARGON.test(text.replace(BRACKETED, "")))
        .map((text) => `${path}: ${text}`),
    );
    expect(bad).toEqual([]);
  });
});
