import { expect, it } from "vitest";
import { buildVaultIndex, frontmatterLineCount, parseMarkdown } from "./markdown";

it("counts the lines of a leading properties block, and nothing else", () => {
  expect(frontmatterLineCount("---\na: 1\n---\n# T")).toBe(3);
  expect(frontmatterLineCount("\uFEFF---\r\na: 1\r\n---\r\nText")).toBe(3);
  expect(frontmatterLineCount("---\n---\nText")).toBe(2);
  expect(frontmatterLineCount("# T\n---\na: 1\n---")).toBe(0);
  expect(frontmatterLineCount("---\nno closing line")).toBe(0);
});

it("retains properties and resolves paths separately from ambiguous titles", () => {
  const props = parseMarkdown("---\naliases: ['Dalga']\ntags:\n  - fizik/optik\n---\n# Başlık\n[[Fizik/Giriş#Özet|git]] ![[resim.png]] [PDF](Ek/a%20b.pdf) `[[Kod]]` #ders");
  expect(props.tags).toEqual(expect.arrayContaining(["fizik/optik", "ders"]));
  expect(props.refs).toEqual(["Fizik/Giriş#Özet", "resim.png", "./Ek/a%20b.pdf"]);
  const first = { path: "Fizik/Giriş.md", ...props };
  const resolve = buildVaultIndex([first, {path:"Kimya/Giriş.md"}, {path:"Ek/a b.pdf"}]);
  expect(resolve("Özet.md", "Giriş")).toHaveLength(2);
  const link = parseMarkdown("[Yol](Giriş.md#Giriş)").refs[0]!;
  expect(resolve("Fizik/A.md", link)).toEqual([first]);
  expect(resolve("Özet.md", "Fizik/Giriş#Özet")).toEqual([first]);
  expect(resolve("Kimya/Giriş.md", "../Fizik/Giriş.md")).toEqual([first]);
  expect(resolve("Özet.md", "Dalga")).toEqual([first]);
  expect(resolve("Özet.md", "Ek/a%20b.pdf")).toHaveLength(1);
  expect(resolve("Özet.md", "../Fizik/Giriş")).toEqual([]);
});
