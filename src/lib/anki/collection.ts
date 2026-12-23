/** Turns an Anki collection database into cards. */
import type { Database, SqlJsStatic, SqlValue } from "sql.js";
import { buildClozeCards } from "@/lib/cloze/cloze";
import { htmlToMarkdown } from "./html";
import { readProtoFields } from "./protobuf";
import { createResult } from "./result";
import { renderTemplate, type TemplateContext } from "./template";
import { AnkiError, MAX_SIDE_CHARS, type AnkiCard, type AnkiLimits, type AnkiProgress, type MediaLabels, type ReadResult } from "./types";

type NoteType = {
  cloze: boolean;
  fields: string[];
  templates: { ord: number; front: string; back: string }[];
};
type Note = { mid: string; tags: string[]; values: string[] };

const DAY_MS = 86_400_000;
// The limits of `src/lib/srs/sm2.ts`, plus an upper ease it does not have.
const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;
const MAX_EASE = 5;
const MAX_INTERVAL_DAYS = 36_500;
const MAX_REVIEWS = 1_000_000;
// Far above any real collection; they stop a hostile one.
const MAX_ROWS = 100_000;
const MAX_FIELDS = 500;
const MAX_TAGS = 100;
const MAX_DECK_NAME = 200;

/** Stops at `maxRows`, and before the values read add up to more than `maxChars`. */
function rows(db: Database, sql: string, maxRows = MAX_ROWS, maxChars = Infinity): SqlValue[][] {
  const statement = db.prepare(sql);
  try {
    const result: SqlValue[][] = [];
    let chars = 0;
    while (statement.step()) {
      if (result.length >= maxRows) throw new AnkiError("too_many");
      const row = statement.get();
      for (const value of row) {
        if (typeof value === "string" || value instanceof Uint8Array) chars += value.length;
      }
      if (chars > maxChars) throw new AnkiError("too_large");
      result.push(row);
    }
    return result;
  } finally {
    statement.free();
  }
}

/** A view in place of a table could produce rows, or compute one, without end. */
function realTables(db: Database): Set<string> {
  return new Set(rows(db, "select name, sql from sqlite_master where type = 'table'", 1000)
    .filter(([, sql]) => /^\s*create\s+table\b/i.test(String(sql)))
    .map(([name]) => String(name).toLowerCase()));
}

/** Schema 11 keeps note types and decks as JSON in `col`. */
function readJsonModels(db: Database): { types: Map<string, NoteType>; decks: Map<string, string> } {
  type Model = {
    type?: number;
    flds: { name: string; ord: number }[];
    tmpls: { ord: number; qfmt: string; afmt: string }[];
  };
  const [models, decks] = rows(db, "select models, decks from col")[0] as [string, string];
  return {
    types: new Map(Object.entries(JSON.parse(models) as Record<string, Model>).map(([id, model]) => [id, {
      cloze: model.type === 1,
      fields: [...model.flds].sort((a, b) => a.ord - b.ord).map((field) => field.name),
      templates: model.tmpls.map((t) => ({ ord: t.ord, front: t.qfmt, back: t.afmt })),
    }])),
    decks: new Map(Object.entries(JSON.parse(decks) as Record<string, { name: string }>).map(([id, deck]) => [id, deck.name])),
  };
}

/**
 * Anki declares its names with its own `unicase` collation, which SQLite here
 * does not have; a table that stores rows by key (`fields`, `templates`) cannot
 * even be read. Dropping it from the schema of our in-memory copy is enough:
 * nothing is looked up or sorted by name.
 */
function dropUnicase(db: Database): void {
  db.run("PRAGMA writable_schema = ON");
  db.run("update sqlite_master set sql = replace(replace(sql, 'COLLATE unicase', ''), 'collate unicase', '')");
  db.run("PRAGMA writable_schema = RESET");
}

/**
 * Schema 15 and later use tables. A note type is cloze when field 1 (`kind`) of
 * its protobuf config is 1.
 */
function readTableModels(db: Database): { types: Map<string, NoteType>; decks: Map<string, string> } {
  const text = new TextDecoder();
  const types = new Map<string, NoteType>();
  for (const [id, config] of rows(db, "select id, config from notetypes")) {
    types.set(String(id), { cloze: readProtoFields(config as Uint8Array).get(1) === 1, fields: [], templates: [] });
  }
  for (const [ntid, ord, name] of rows(db, "select ntid, ord, name from fields")) {
    const type = types.get(String(ntid));
    const at = Number(ord);
    if (type && Number.isInteger(at) && at >= 0 && at < MAX_FIELDS) type.fields[at] = String(name);
  }
  // CardTemplateConfig: field 1 is the question format, field 2 the answer format.
  for (const [ntid, ord, config] of rows(db, "select ntid, ord, config from templates")) {
    const fields = readProtoFields(config as Uint8Array);
    const format = (key: number): string => {
      const value = fields.get(key);
      return value instanceof Uint8Array ? text.decode(value) : "";
    };
    types.get(String(ntid))?.templates.push({ ord: Number(ord), front: format(1), back: format(2) });
  }
  const decks = new Map(rows(db, "select id, name from decks")
    .map(([id, name]) => [String(id), String(name).replaceAll("\x1f", "::")]));
  return { types, decks };
}

function dueDay(crt: number, days: number): number {
  const date = new Date(crt * 1000);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
/** A file may hold text, infinity or negatives where a count belongs. */
const count = (value: number, max: number): number => (Number.isFinite(value) ? clamp(Math.trunc(value), 0, max) : 0);

function progressOf(
  crt: number,
  type: number,
  due: number,
  ivl: number,
  factor: number,
  reps: number,
  lapses: number,
): AnkiProgress | undefined {
  if (type !== 1 && type !== 2 && type !== 3) return undefined;
  // SM-2 multiplies the interval: a review card at 0 days would stay there.
  const interval = type === 1 ? 0 : Math.max(1, count(ivl, MAX_INTERVAL_DAYS));
  const reviews = count(reps, MAX_REVIEWS);
  const failures = count(lapses, MAX_REVIEWS);
  // Anki counts every review; SM-2 needs the successful streak, and a long
  // interval with a streak below 2 would fall back to 1 or 6 days.
  const repetitions = type === 2 ? Math.max(2, reviews - failures) : 0;
  // Learning steps store seconds since 1970, everything else days since `crt`.
  const day = Number.isFinite(due) ? due : 0;
  const dueAt = day > 1_000_000_000
    ? day * 1000
    : dueDay(count(crt, 4_000_000_000), clamp(Math.trunc(day), -MAX_INTERVAL_DAYS, MAX_INTERVAL_DAYS));
  return {
    ease: Number.isFinite(factor) && factor > 0 ? clamp(factor / 1000, MIN_EASE, MAX_EASE) : DEFAULT_EASE,
    interval,
    repetitions,
    lapses: failures,
    reviews: Math.max(1, reviews),
    dueAt: clamp(dueAt, 0, Date.now() + MAX_INTERVAL_DAYS * DAY_MS),
  };
}

const withoutAnswerRule = (template: string): string => template.replace(/<hr\s+id\s*=\s*["']?answer["']?\s*\/?>/gi, "");

type Built = { card: Pick<AnkiCard, "question" | "answer" | "cloze">; media: boolean } | keyof ReadResult["skipped"];

/** What all cloze cards of one note share, so a long note is converted once. */
type ClozeNote = { front: string; extra: string; media: boolean; cards: ReturnType<typeof buildClozeCards> } | keyof ReadResult["skipped"];

type Convert = (source: string, context: TemplateContext) => ReturnType<typeof htmlToMarkdown>;

function fieldsOf(type: NoteType, note: Note): Record<string, string> {
  return Object.fromEntries([
    ["Tags", note.tags.join(" ")],
    ...type.fields.flatMap((name, index) => (name === undefined ? [] : [[name, note.values[index] ?? ""]])),
  ]);
}

function readClozeNote(type: NoteType, note: Note, convert: Convert): ClozeNote {
  const template = type.templates[0];
  if (!template) return "emptyFront";
  const fields = fieldsOf(type, note);
  const front = convert(template.front, { fields });
  if (front.tooLong || front.markdown.length > MAX_SIDE_CHARS) return "tooLong";
  if (!front.markdown) return "emptyFront";
  if (front.onlyMedia) return "imageOnly";
  // The answer side repeats the question; what is left is the extra note.
  const asked = [...template.front.matchAll(/\{\{([^{}#^/]+)\}\}/g)].map((match) => match[1]!.split(":").pop()!.trim());
  const rest = { ...fields, ...Object.fromEntries(asked.map((name) => [name, ""])) };
  const extra = convert(withoutAnswerRule(template.back), { fields: rest, frontSide: "", cloze: () => "", answerSide: true });
  if (extra.tooLong || extra.markdown.length > MAX_SIDE_CHARS) return "tooLong";
  return {
    front: front.markdown,
    extra: extra.markdown,
    media: front.hasMedia || extra.hasMedia,
    cards: buildClozeCards(front.markdown),
  };
}

function clozeCard(shared: ClozeNote, noteKey: string, ord: number): Built {
  if (typeof shared === "string") return shared;
  const entry = shared.cards.find((card) => card.index === ord + 1);
  if (!entry) return "cloze";
  const { front, extra, media } = shared;
  return {
    card: {
      question: entry.question,
      answer: extra ? `${entry.answer}\n\n${extra}` : entry.answer,
      cloze: { text: front, index: entry.index, noteKey, ...(extra ? { extra } : {}) },
    },
    media,
  };
}

function basicCard(type: NoteType, note: Note, ord: number, convert: Convert): Built {
  const template = type.templates.find((entry) => entry.ord === ord);
  if (!template) return "emptyFront";
  const fields = fieldsOf(type, note);
  const front = convert(template.front, { fields });
  if (front.tooLong) return "tooLong";
  if (!front.markdown) return "emptyFront";
  if (front.onlyMedia) return "imageOnly";
  const back = convert(withoutAnswerRule(template.back), { fields, frontSide: "", answerSide: true });
  if (back.tooLong) return "tooLong";
  if (!back.markdown) return "emptyAnswer";
  return { card: { question: front.markdown, answer: back.markdown }, media: front.hasMedia || back.hasMedia };
}

export function readCollection(
  SQL: SqlJsStatic,
  bytes: Uint8Array,
  limits: AnkiLimits,
  labels: MediaLabels,
): ReadResult {
  let db: Database | null = null;
  try {
    db = new SQL.Database(bytes);
    dropUnicase(db);
    const tables = realTables(db);
    const modern = tables.has("notetypes");
    const needed = ["col", "notes", "cards", ...(modern ? ["fields", "templates", "decks"] : [])];
    if (!needed.every((name) => tables.has(name))) throw new AnkiError("broken");
    const { types, decks } = modern ? readTableModels(db) : readJsonModels(db);
    const crt = Number(rows(db, "select crt from col", 1)[0]?.[0] ?? 0);

    const noteRows = rows(db, "select id, mid, tags, flds from notes", limits.maxNotes, limits.maxCollectionBytes);
    const notes = new Map<string, Note>(noteRows.map(([id, mid, tags, flds]) => [
      String(id),
      {
        mid: String(mid),
        tags: String(tags).trim().split(/\s+/, MAX_TAGS).filter(Boolean),
        values: String(flds).split("\x1f", MAX_FIELDS),
      },
    ]));

    const convert: Convert = (source, context) => htmlToMarkdown(renderTemplate(source, context), labels);
    const { result, add } = createResult(limits);
    // Cast, not annotated: control flow would narrow the first value to `never` in the loop.
    let cloze = null as { noteKey: string; shared: ClozeNote } | null;
    const cards = rows(
      db,
      "select nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid from cards order by nid, ord",
      limits.maxCards,
      limits.maxCollectionBytes,
    );
    for (const row of cards) {
      const [, , ord, type, queue, due, ivl, factor, reps, lapses, odue, odid] = row.map(Number);
      const noteKey = String(row[0]);
      const note = notes.get(noteKey);
      const noteType = note && types.get(note.mid);
      let built: Built = "emptyFront";
      if (note && noteType?.cloze) {
        if (cloze?.noteKey !== noteKey) cloze = { noteKey, shared: readClozeNote(noteType, note, convert) };
        built = clozeCard(cloze.shared, noteKey, ord!);
      } else if (note && noteType) built = basicCard(noteType, note, ord!, convert);
      if (typeof built === "string") {
        result.skipped[built] += 1;
        continue;
      }
      // A card in a filtered deck keeps its real deck and due day aside.
      const deck = (decks.get(String(odid ? row[11] : row[1])) ?? "Default").slice(0, MAX_DECK_NAME);
      const progress = progressOf(crt, type!, odid && odue ? odue : due!, ivl!, factor!, reps!, lapses!);
      add(
        {
          ...built.card,
          deck,
          tags: note!.tags,
          ...(queue === -1 ? { suspended: true as const } : {}),
          ...(progress ? { progress } : {}),
        },
        built.media,
      );
    }
    return result;
  } catch (error) {
    throw error instanceof AnkiError ? error : new AnkiError("broken");
  } finally {
    db?.close();
  }
}
