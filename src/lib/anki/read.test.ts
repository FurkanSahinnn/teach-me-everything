import initSqlJs from "sql.js/dist/sql-wasm-inline.js";
import { describe, expect, it } from "vitest";
import { BASIC, CLOZE, CRT, REVERSED, pack, schema11, schema18, zstd, type CardRow, type NoteRow } from "./fixtures.test-helpers";
import { readAnkiFile, type ReadOptions } from "./read";
import { importAnkiCards } from "@/lib/db/anki-import";
import { applyReview, listFlashcardsByWorkspace } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import { computeSm2 } from "@/lib/srs/sm2";

const options: ReadOptions = { loadSql: () => initSqlJs() };
const read = (bytes: Uint8Array, name = "d.apkg", extra: Partial<ReadOptions> = {}) =>
  readAnkiFile(bytes, name, { ...options, ...extra });

const NOTES: NoteRow[] = [
  { id: 1, mid: BASIC.id, tags: "fizik optik", fields: ["<b>Işık</b> nedir?", "Dalga"] },
  { id: 2, mid: REVERSED.id, fields: ["su", "water"] },
  { id: 3, mid: CLOZE.id, fields: ["{{c1::Paris}} {{c2::Fransa}}'dadır", "Ek bilgi"] },
];
const CARDS: CardRow[] = [
  { id: 11, nid: 1, did: 2 },
  { id: 21, nid: 2, ord: 0 },
  { id: 22, nid: 2, ord: 1 },
  { id: 31, nid: 3, ord: 0 },
  { id: 32, nid: 3, ord: 1 },
];
const DECKS = { 1: "Default", 2: "Ana::Alt" };

describe("readAnkiFile: packages", () => {
  it.each([
    ["schema 11 in collection.anki2", async () => pack({ "collection.anki2": await schema11(NOTES, CARDS, DECKS), media: "{}" })],
    ["schema 18 in collection.anki21b", async () => pack({
      "collection.anki2": await schema11([{ id: 9, mid: BASIC.id, fields: ["Please update to the latest Anki version", "x"] }], [{ id: 9, nid: 9 }]),
      "collection.anki21b": zstd(await schema18(NOTES, CARDS, DECKS)),
      meta: new Uint8Array([8, 3]),
    })],
    ["schema 11 in collection.anki21 next to the stub", async () => pack({
      "collection.anki2": await schema11([{ id: 9, mid: BASIC.id, fields: ["stub", "x"] }], [{ id: 9, nid: 9 }]),
      "collection.anki21": await schema11(NOTES, CARDS, DECKS),
    })],
  ])("reads %s", async (_label, build) => {
    const result = await read(await build());
    expect(result.cards.map(({ deck, question, answer }) => [deck, question, answer])).toEqual([
      ["Ana::Alt", "**Işık** nedir?", "Dalga"],
      ["Default", "su", "water"],
      ["Default", "water", "su"],
      ["Default", "[...] Fransa'dadır", "Paris\n\nEk bilgi"],
      ["Default", "Paris [...]'dadır", "Fransa\n\nEk bilgi"],
    ]);
    expect(result.cards[0]!.tags).toEqual(["fizik", "optik"]);
    expect(result.cards[3]!.cloze).toEqual({ text: "{{c1::Paris}} {{c2::Fransa}}'dadır", index: 1, noteKey: "3", extra: "Ek bilgi" });
    expect(result.cards[4]!.cloze).toMatchObject({ index: 2, noteKey: "3" });
    expect(result.hasProgress).toBe(false);
  });

  it("counts skipped, image and suspended cards", async () => {
    const notes: NoteRow[] = [
      { id: 1, mid: BASIC.id, fields: ["", "boş ön"] },
      { id: 2, mid: BASIC.id, fields: ['<img src="a.png">', "yalnız görsel"] },
      { id: 3, mid: BASIC.id, fields: ['Bu ne? <img src="b.png">', "kalp"] },
      { id: 4, mid: CLOZE.id, fields: ["boşluk yok", ""] },
      { id: 5, mid: BASIC.id, fields: ["askıda", "evet"] },
      { id: 6, mid: BASIC.id, fields: ["cevapsız", ""] },
    ];
    const cards = notes.map((note) => ({ id: note.id * 10, nid: note.id, ...(note.id === 5 ? { queue: -1 } : {}) }));
    const result = await read(pack({ "collection.anki2": await schema11(notes, cards) }));

    expect(result.skipped).toEqual({ emptyFront: 1, imageOnly: 1, cloze: 1, emptyAnswer: 1, tooLong: 0 });
    expect(result.mediaCards).toBe(1);
    expect(result.cards.map((card) => [card.question, card.suspended ?? false])).toEqual([
      ["Bu ne? [görsel: b.png]", false],
      ["askıda", true],
    ]);
  });

  it("reads review data within the app's limits", async () => {
    const notes: NoteRow[] = [{ id: 1, mid: BASIC.id, fields: ["a", "b"] }, { id: 2, mid: BASIC.id, fields: ["c", "d"] }];
    const cards: CardRow[] = [
      { id: 10, nid: 1, type: 2, queue: 2, due: 30, ivl: 50_000, factor: 900, reps: 7, lapses: 2 },
      { id: 20, nid: 2 },
    ];
    const result = await read(pack({ "collection.anki2": await schema11(notes, cards) }));

    const due = new Date(CRT * 1000);
    due.setHours(0, 0, 0, 0);
    due.setDate(due.getDate() + 30);
    expect(result.hasProgress).toBe(true);
    expect(result.cards[0]!.progress).toEqual({ ease: 1.3, interval: 36_500, repetitions: 5, lapses: 2, reviews: 7, dueAt: due.getTime() });
    expect(result.cards[1]!.progress).toBeUndefined();
  });

  it("explains broken, foreign and oversized files", async () => {
    const good = pack({ "collection.anki2": await schema11(NOTES, CARDS) });
    await expect(read(pack({ "okubeni.txt": "x" }))).rejects.toMatchObject({ code: "no_collection" });
    await expect(read(pack({ "collection.anki2": "bu veritabanı değil".repeat(100) }))).rejects.toMatchObject({ code: "broken" });
    await expect(read(good.slice(0, 100))).rejects.toMatchObject({ code: "broken" });
    await expect(read(good, "d.apkg", { limits: { maxFileBytes: 10 } })).rejects.toMatchObject({ code: "too_large" });
    await expect(read(good, "d.apkg", { limits: { maxCollectionBytes: 1000 } })).rejects.toMatchObject({ code: "too_large" });
    await expect(read(good, "d.apkg", { limits: { maxNotes: 2 } })).rejects.toMatchObject({ code: "too_many" });
    await expect(read(good, "d.pdf")).rejects.toMatchObject({ code: "unsupported" });
  });
});

describe("readAnkiFile on hostile collections", () => {
  async function tampered(...statements: string[]): Promise<Uint8Array> {
    const SQL = await initSqlJs();
    const db = new SQL.Database(await schema11([{ id: 1, mid: BASIC.id, fields: ["q", "a"] }], [{ id: 1, nid: 1 }]));
    for (const statement of statements) db.run(statement);
    return pack({ "collection.anki2": db.export() });
  }
  const schedule = (values: string) => tampered(
    "drop table cards",
    "create table cards (id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid)",
    `insert into cards values (1,1,1,0,${values},0,0)`,
  );

  it.each([
    ["text in place of numbers", "2,2,'x','x','x','x','x'"],
    ["text interval", "2,2,5,'x',2500,5,1"],
    ["infinity", "2,2,9e999,9e999,9e999,9e999,9e999"],
    ["negative values", "2,2,-99999,-5,-5,-5,-5"],
    ["huge values", "2,2,900000,900000,900000,900000.5,900000"],
    ["a day far in the past", "2,2,-1e8,3,2500,5,1"],
  ])("keeps review data with %s usable", async (_label, values) => {
    const card = (await read(await schedule(values))).cards[0]!;
    const progress = card.progress!;
    for (const value of Object.values(progress)) expect(Number.isFinite(value)).toBe(true);
    expect(progress.ease).toBeGreaterThanOrEqual(1.3);
    expect(progress.ease).toBeLessThanOrEqual(5);
    for (const value of [progress.interval, progress.repetitions, progress.lapses, progress.reviews]) {
      expect(Number.isInteger(value) && value >= 0).toBe(true);
    }
    expect(progress.interval).toBeLessThanOrEqual(36_500);

    await importAnkiCards({ workspaceId: "hostile", color: "x", cards: [card], keepProgress: true });
    const [saved] = await listFlashcardsByWorkspace("hostile");
    for (const rating of ["again", "hard", "good", "easy"] as const) {
      const next = computeSm2(saved!, rating);
      expect(Number.isFinite(new Date(next.dueAt).getTime())).toBe(true);
    }
    // SM-2 multiplies the interval, so a card that starts at 0 days would never leave today.
    expect(computeSm2(saved!, "good").interval).toBeGreaterThan(0);
    await applyReview(saved!.id, "easy", computeSm2(saved!, "easy"));
    expect(Number.isFinite((await listFlashcardsByWorkspace("hostile"))[0]!.dueAt)).toBe(true);
    await db.flashcards.clear();
    await db.reviewLogs.clear();
  });

  it("reads only real tables, so an endless view cannot run", async () => {
    const endless = "with recursive c(x) as (select 1 union all select x+1 from c)";
    for (const table of ["col", "notes", "cards"]) {
      const file = await tampered(`alter table ${table} rename to old`, `create view ${table} as ${endless} select x as id from c`);
      await expect(read(file)).rejects.toMatchObject({ code: "broken" });
    }
  });

  it("stops reading rows at the limit", async () => {
    const file = await tampered("insert into notes select id + 1, mid, tags, flds from notes");
    await expect(read(file, "d.apkg", { limits: { maxNotes: 1 } })).rejects.toMatchObject({ code: "too_many" });
  });

  it("counts long cards and limits the text of all cards together", async () => {
    const long = "a".repeat(20_001);
    const notes: NoteRow[] = [
      { id: 1, mid: BASIC.id, fields: [long, "b"] },
      { id: 2, mid: BASIC.id, fields: ["x".repeat(200_000), "b"] },
      { id: 3, mid: CLOZE.id, fields: [`{{c1::a}} ${long}`, ""] },
      { id: 4, mid: BASIC.id, fields: ["kısa", "evet"] },
    ];
    const file = pack({ "collection.anki2": await schema11(notes, notes.map((note) => ({ id: note.id, nid: note.id }))) });
    const result = await read(file);
    expect(result.cards.map((card) => card.question)).toEqual(["kısa"]);
    expect(result.skipped.tooLong).toBe(3);
    await expect(read(file, "d.apkg", { limits: { maxOutputChars: 5 } })).rejects.toMatchObject({ code: "too_large" });
  });

  it("imports 20,000 ordinary notes", async () => {
    const notes = Array.from({ length: 20_000 }, (_, index): NoteRow =>
      ({ id: index + 1, mid: BASIC.id, tags: "kelime", fields: [`<b>word ${index}</b>`, `<div>anlam ${index}</div>`] }));
    const file = pack({ "collection.anki2": await schema11(notes, notes.map((note) => ({ id: note.id, nid: note.id }))) });
    const start = performance.now();
    const result = await read(file);
    process.stdout.write(`## 20000 notes read in ${(performance.now() - start).toFixed(0)}ms\n`);
    expect(result.cards).toHaveLength(20_000);
  }, 60_000);
});
