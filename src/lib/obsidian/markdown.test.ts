import { expect, it } from "vitest";
import { buildVaultIndex, parseMarkdown } from "./markdown";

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
