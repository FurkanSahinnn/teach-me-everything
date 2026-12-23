// Builds real Anki packages for the tests. Not imported by the app.
import { strToU8, zipSync, type Zippable } from "fflate";
import initSqlJs from "sql.js/dist/sql-wasm-inline.js";
import type { Database } from "sql.js";
import * as zlib from "node:zlib";

export type CardRow = { id: number; nid: number; did?: number; ord?: number; type?: number; queue?: number; due?: number; ivl?: number; factor?: number; reps?: number; lapses?: number };
export type NoteRow = { id: number; mid: number; tags?: string; fields: string[] };

export const BASIC = {
  id: 100,
  name: "Basic",
  type: 0,
  flds: [{ name: "Front", ord: 0 }, { name: "Back", ord: 1 }],
  tmpls: [{ name: "Card 1", ord: 0, qfmt: "{{Front}}", afmt: "{{FrontSide}}\n<hr id=answer>\n{{Back}}" }],
};
export const REVERSED = {
  id: 101,
  name: "Basic (and reversed card)",
  type: 0,
  flds: BASIC.flds,
  tmpls: [...BASIC.tmpls, { name: "Card 2", ord: 1, qfmt: "{{Back}}", afmt: "{{FrontSide}}<hr id=answer>{{Front}}" }],
};
export const CLOZE = {
  id: 102,
  name: "Cloze",
  type: 1,
  flds: [{ name: "Text", ord: 0 }, { name: "Back Extra", ord: 1 }],
  tmpls: [{ name: "Cloze", ord: 0, qfmt: "{{cloze:Text}}", afmt: "{{cloze:Text}}<br>\n{{Back Extra}}" }],
};
export const CRT = Math.floor(new Date(2025, 0, 10, 4).getTime() / 1000);

function insertRows(db: Database, notes: NoteRow[], cards: CardRow[]): void {
  db.run("create table notes (id integer primary key, mid integer, tags text, flds text)");
  db.run("create table cards (id integer primary key, nid integer, did integer, ord integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, odue integer, odid integer)");
  for (const n of notes) db.run("insert into notes values (?,?,?,?)", [n.id, n.mid, ` ${n.tags ?? ""} `, n.fields.join("\x1f")]);
  for (const c of cards) {
    db.run("insert into cards values (?,?,?,?,?,?,?,?,?,?,?,0,0)", [c.id, c.nid, c.did ?? 1, c.ord ?? 0, c.type ?? 0, c.queue ?? 0, c.due ?? 1, c.ivl ?? 0, c.factor ?? 0, c.reps ?? 0, c.lapses ?? 0]);
  }
}

export async function schema11(notes: NoteRow[], cards: CardRow[], deckNames: Record<number, string> = { 1: "Default" }): Promise<Uint8Array> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("create table col (id integer primary key, crt integer, models text, decks text)");
  const models = Object.fromEntries([BASIC, REVERSED, CLOZE].map((m) => [m.id, m]));
  const decks = Object.fromEntries(Object.entries(deckNames).map(([id, name]) => [id, { id: Number(id), name }]));
  db.run("insert into col values (1,?,?,?)", [CRT, JSON.stringify(models), JSON.stringify(decks)]);
  insertRows(db, notes, cards);
  return db.export();
}

const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...varint(Math.floor(n / 128))]);
const protoString = (field: number, value: string): number[] => {
  const bytes = [...strToU8(value)];
  return [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
};

/** Schema 18 as Anki writes it, including the `unicase` collation sql.js lacks. */
export async function schema18(notes: NoteRow[], cards: CardRow[], deckNames: Record<number, string> = { 1: "Default" }): Promise<Uint8Array> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("create table col (id integer primary key, crt integer, models text, decks text)");
  db.run("insert into col values (1,?,'','')", [CRT]);
  db.run("create table notetypes (id integer primary key, name text, config blob)");
  db.run("create table fields (ntid integer, ord integer, name text, config blob, primary key (ntid, ord)) without rowid");
  db.run("create table templates (ntid integer, ord integer, name text, config blob, primary key (ntid, ord)) without rowid");
  db.run("create table decks (id integer primary key, name text, kind blob)");
  db.run("create unique index idx_decks_name on decks (name)");
  for (const m of [BASIC, REVERSED, CLOZE]) {
    // NotetypeConfig: field 1 = kind (1 is cloze), field 3 = css.
    db.run("insert into notetypes values (?,?,?)", [m.id, m.name, new Uint8Array([...(m.type ? [8, 1] : []), ...protoString(3, ".card {}")])]);
    for (const f of m.flds) db.run("insert into fields values (?,?,?,x'')", [m.id, f.ord, f.name]);
    for (const t of m.tmpls) db.run("insert into templates values (?,?,?,?)", [m.id, t.ord, t.name, new Uint8Array([...protoString(1, t.qfmt), ...protoString(2, t.afmt)])]);
  }
  for (const [id, name] of Object.entries(deckNames)) db.run("insert into decks values (?,?,x'')", [Number(id), name.replaceAll("::", "\x1f")]);
  insertRows(db, notes, cards);
  db.run("PRAGMA writable_schema=ON");
  db.run("update sqlite_master set sql=replace(sql,'name text','name text collate unicase') where type='table'");
  return db.export();
}

export function zstd(data: Uint8Array): Uint8Array {
  const compress = (zlib as unknown as { zstdCompressSync: (d: Uint8Array) => Uint8Array }).zstdCompressSync;
  return new Uint8Array(compress(data));
}

export function pack(files: Record<string, Uint8Array | string>): Uint8Array {
  const zippable: Zippable = {};
  for (const [name, value] of Object.entries(files)) zippable[name] = typeof value === "string" ? strToU8(value) : value;
  return zipSync(zippable);
}
