import { unzipSync, strFromU8 } from "fflate";
import initSqlJs from "sql.js/dist/sql-wasm-inline.js";
import { describe, expect, it } from "vitest";
import { buildClozeCards } from "@/lib/cloze/cloze";
import type { FlashcardRecord } from "@/lib/db/types";
import { buildAnkiTextFile, buildApkg, markdownToAnkiHtml, type ExportInput } from "./export";
import { readAnkiFile } from "./read";

const loadSql = () => initSqlJs();
const DUE = new Date(2026, 2, 5).getTime();

function card(id: string, patch: Partial<FlashcardRecord>): FlashcardRecord {
  return {
    id, workspaceId: "ws", question: "s", answer: "c", tags: [], ease: 2.5, interval: 0, repetitions: 0, dueAt: 1,
    lastReviewedAt: null, lastRating: null, reviewCount: 0, successCount: 0, againCount: 0, leech: false, lapses: 0,
    createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, ...patch,
  };
}

const TEXT = "{{c1::Işık}} bir {{c2::dalga}}; $x^{2}$";
const cloze = buildClozeCards(TEXT).map((entry) =>
  card(`z${entry.index}`, {
    deckId: "d2", question: entry.question, answer: `${entry.answer}\n\nek`,
    cloze: { text: TEXT, index: entry.index, groupId: "g1", extra: "ek" },
  }),
);
const CARDS = [
  card("a", { deckId: "d1", question: "**Kalın** $a_1 < b_2$\nikinci satır", answer: "- bir\n- iki", tags: ["iki kelime"] }),
  card("b", { question: "Kod:\n\n```js\nif (a<b) {}\n```", answer: "| a | b |\n| --- | --- |\n| 1 | 2 |\n\n$$\\sum_i x_i$$",
    ease: 2.1, interval: 12, repetitions: 3, reviewCount: 4, lapses: 1, dueAt: DUE }),
  ...cloze,
];
const INPUT: ExportInput = {
  cards: CARDS,
  deckName: (entry) => (entry.deckId === "d1" ? "Ana / Alt" : entry.deckId === "d2" ? "Fizik" : "Alan"),
  includeProgress: false,
};
const simple = (cards: { question: string; answer: string }[]) => cards.map(({ question, answer }) => [question, answer]).sort();

describe("Anki export", () => {
  it("writes HTML with Anki math", () => {
    expect(markdownToAnkiHtml("$a<b$ ve $$c$$ **d** <i>")).toBe("\\(a&lt;b\\) ve \\[c\\] <strong>d</strong> &lt;i&gt;");
    expect(markdownToAnkiHtml("5$ ve 10$")).toBe("5$ ve 10$");
  });

  it("writes a schema 11 package that reads back as the same cards", async () => {
    const bytes = await buildApkg(INPUT, loadSql);
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(["collection.anki2", "media"]);
    expect(strFromU8(files.media!)).toBe("{}");

    const result = await readAnkiFile(bytes, "x.apkg", { loadSql });
    expect(simple(result.cards)).toEqual(simple(CARDS));
    expect(result.cards.map((entry) => entry.deck).sort()).toEqual(["Alan", "Ana::Alt", "Fizik", "Fizik"]);
    expect(result.cards.find((entry) => entry.cloze)!.cloze).toMatchObject({ text: TEXT, extra: "ek" });
    expect(result.cards.find((entry) => entry.tags.length)!.tags).toEqual(["iki_kelime"]);
    expect(result.hasProgress).toBe(false);
  });

  it("keeps note ids stable and siblings in one note", async () => {
    const SQL = await initSqlJs();
    const notes = async (input: ExportInput) => {
      const db = new SQL.Database(unzipSync(await buildApkg(input, loadSql))["collection.anki2"]!);
      return {
        col: db.exec("select ver from col")[0]!.values[0]![0],
        guids: db.exec("select guid, mid from notes order by guid")[0]!.values,
        cards: db.exec("select count(*) from cards")[0]!.values[0]![0],
      };
    };
    const first = await notes(INPUT);
    const second = await notes({ ...INPUT, cards: CARDS.map((entry) => ({ ...entry, updatedAt: entry.updatedAt + 5000 })) });
    expect(first.col).toBe(11);
    expect(first.guids).toHaveLength(3);
    expect(first.cards).toBe(4);
    expect(second.guids).toEqual(first.guids);
  });

  it("takes the review progress along when asked", async () => {
    const result = await readAnkiFile(await buildApkg({ ...INPUT, includeProgress: true }, loadSql), "x.apkg", { loadSql });
    expect(result.cards.find((entry) => entry.progress)!.progress).toEqual({ ease: 2.1, interval: 12, repetitions: 3, lapses: 1, reviews: 4, dueAt: DUE });
    expect(result.cards.filter((entry) => entry.progress)).toHaveLength(1);
  });

  it("writes text with header lines that reads back as the same cards", async () => {
    const content = await buildAnkiTextFile(INPUT);
    expect(content.split("\n").slice(0, 6)).toEqual([
      "#separator:tab", "#html:true", "#guid column:1", "#notetype column:2", "#deck column:3", "#tags column:6",
    ]);
    const result = await readAnkiFile(new TextEncoder().encode(content), "x.txt", { loadSql });
    expect(simple(result.cards)).toEqual(simple(CARDS));
  });
});
