import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// An undefined custom property fails silently: the element just loses its
// colour or shadow. Themes switch on data-theme, so `dark:` never applies either.
const SRC = path.resolve(__dirname, "..");

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => (f.endsWith(".tsx") && !f.endsWith(".test.tsx")) || f.endsWith("globals.css"))
  .map((f) => ({ name: f.replaceAll("\\", "/"), text: readFileSync(path.join(SRC, f), "utf8") }));

// Declarations: CSS `--x:`, inline style keys `"--x":` and next/font `variable: "--x"`.
const declared = new Set(
  files.flatMap((f) => [
    ...[...f.text.matchAll(/(--[\w-]+)["']?\s*\]?\s*:/g)].map((m) => m[1]!),
    ...[...f.text.matchAll(/variable:\s*["'](--[\w-]+)["']/g)].map((m) => m[1]!),
  ]),
);

function violations(pattern: RegExp, keep: (match: RegExpMatchArray) => boolean = () => true): string[] {
  return files.flatMap((f) =>
    f.text.split("\n").flatMap((line, i) =>
      [...line.matchAll(pattern)].filter(keep).map((m) => `${f.name}:${i + 1} ${m[0]}`),
    ),
  );
}

it("uses only custom properties that exist", () => {
  // A `var(--x, fallback)` reference is safe without a declaration.
  expect(violations(/var\(\s*(--[\w-]+)\s*\)/g, (m) => !declared.has(m[1]!))).toEqual([]);
});

it("uses no colour class for a token that does not exist", () => {
  expect(
    violations(/(?<![\w-])(?:text|bg|border|ring|fill|stroke|from|to|divide|outline)-(?:ink-soft|line|paper-soft|success)(?![\w-])/g),
  ).toEqual([]);
});

it("uses only declared shades of the palette families", () => {
  const family = /(?<![\w-])(?:text|bg|border|ring|fill|stroke|from|to|divide|outline)-((?:ink|paper|rule|accent)-[a-z0-9]+(?:-[a-z]+)?)(?![\w-])/g;
  expect(violations(family, (m) => !declared.has(`--color-${m[1]}`))).toEqual([]);
});

it("never uses the dark: prefix", () => {
  expect(violations(/(?<![\w-])dark:[a-z[!-]/g)).toEqual([]);
});
