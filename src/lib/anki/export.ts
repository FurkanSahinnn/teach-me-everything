/**
 * Cards to Anki: an `.apkg` in the schema 11 layout every current Anki opens,
 * or a text file with Anki's header lines.
 */
import { strToU8, zipSync } from "fflate";
import MarkdownIt from "markdown-it";
import type { FlashcardRecord } from "@/lib/db/types";
import { loadSql as defaultLoadSql, type LoadSql } from "./sql";

export type ExportInput = {
  cards: FlashcardRecord[];
  /** Levels separated by " / ". */
  deckName: (card: FlashcardRecord) => string;
  includeProgress: boolean;
};

const DAY_MS = 86_400_000;
// Fixed, so that exporting again reuses the same two note types in Anki.
const BASIC_TYPE = 1_734_912_000_001;
const CLOZE_TYPE = 1_734_912_000_002;

const md = new MarkdownIt({ html: false, breaks: true }).disable(["code", "image"]);
const escapeHtml = (text: string): string => md.utils.escapeHtml(text);

export function markdownToAnkiHtml(markdown: string): string {
  const math: string[] = [];
  const source = markdown.replace(
    /(```[\s\S]*?(?:```|$)|`[^`\n]*`)|\$\$([\s\S]+?)\$\$|(?<![\\$\w])\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\d$])/g,
    (whole, code: string | undefined, block: string | undefined, inline: string | undefined) => {
      if (code !== undefined) return whole;
      const html = block !== undefined ? `\\[${escapeHtml(block)}\\]` : `\\(${escapeHtml(inline ?? "")}\\)`;
      return `\ue000${math.push(html) - 1}\ue001`;
    },
  );
  let html = md.render(source).trim();
  if (html.startsWith("<p>") && html.indexOf("</p>") === html.length - 4) html = html.slice(3, -4);
  // Line breaks between tags mean nothing; inside code they are the content.
  return html
    .split(/(<pre>[\s\S]*?<\/pre>)/)
    .map((part, index) => (index % 2 ? part : part.replaceAll("\n", "")))
    .join("")
    .replace(/\ue000(\d+)\ue001/g, (_, index: string) => math[Number(index)] ?? "");
}

type Note = {
  key: string;
  cloze: boolean;
  deck: string;
  tags: string[];
  fields: [string, string];
  updatedAt: number;
  cards: { ord: number; card: FlashcardRecord }[];
};

function toNotes({ cards, deckName }: ExportInput): Note[] {
  const notes = new Map<string, Note>();
  for (const card of [...cards].sort((a, b) => a.createdAt - b.createdAt)) {
    const key = card.cloze ? `cloze:${card.cloze.groupId}` : `card:${card.id}`;
    let note = notes.get(key);
    if (!note) {
      note = {
        key,
        cloze: Boolean(card.cloze),
        deck: deckName(card).split(" / ").join("::"),
        // Anki separates tags with spaces.
        tags: card.tags.map((tag) => tag.trim().replace(/\s+/g, "_")).filter(Boolean),
        fields: card.cloze
          ? [markdownToAnkiHtml(card.cloze.text), ""]
          : [markdownToAnkiHtml(card.question), markdownToAnkiHtml(card.answer)],
        updatedAt: card.updatedAt,
        cards: [],
      };
      notes.set(key, note);
    }
    if (card.cloze && !note.fields[1]) note.fields[1] = markdownToAnkiHtml(card.cloze.extra ?? "");
    note.updatedAt = Math.max(note.updatedAt, card.updatedAt);
    note.cards.push({ ord: card.cloze ? card.cloze.index - 1 : 0, card });
  }
  return [...notes.values()];
}

async function sha1(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Derived from the card or cloze group, so a second export updates in Anki.
const guidOf = async (note: Note): Promise<string> => `tme${(await sha1(note.key)).slice(0, 16)}`;

function midnight(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0);
}

function quoteField(value: string): string {
  return /[\t\r\n"]|^#/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export async function buildAnkiTextFile(input: ExportInput): Promise<string> {
  const lines = ["#separator:tab", "#html:true", "#guid column:1", "#notetype column:2", "#deck column:3", "#tags column:6"];
  for (const note of toNotes(input)) {
    lines.push(
      [await guidOf(note), note.cloze ? "Cloze" : "Basic", note.deck, ...note.fields, note.tags.join(" ")]
        .map(quoteField)
        .join("\t"),
    );
  }
  return `${lines.join("\n")}\n`;
}

const CSS = ".card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }\n.cloze { font-weight: bold; color: blue; }";

function noteType(id: number, cloze: boolean, now: number) {
  const names = cloze ? ["Text", "Back Extra"] : ["Front", "Back"];
  return {
    id,
    name: cloze ? "TME Cloze" : "TME Basic",
    type: cloze ? 1 : 0,
    mod: now,
    usn: -1,
    sortf: 0,
    did: 1,
    flds: names.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: "Arial", size: 20, media: [] })),
    tmpls: [{
      name: cloze ? "Cloze" : "Card 1",
      ord: 0,
      qfmt: cloze ? "{{cloze:Text}}" : "{{Front}}",
      afmt: cloze ? "{{cloze:Text}}<br>\n{{Back Extra}}" : "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
      bqfmt: "",
      bafmt: "",
      did: null,
    }],
    css: CSS,
    latexPre: "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n",
    latexPost: "\\end{document}",
    latexsvg: false,
    req: [[0, "any", [0]]],
    tags: [],
    vers: [],
  };
}

function deckJson(id: number, name: string, now: number) {
  return {
    id, name, mod: now, usn: -1, desc: "", dyn: 0, conf: 1, extendNew: 0, extendRev: 0,
    collapsed: false, browserCollapsed: false,
    newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
  };
}

const DECK_OPTIONS = {
  id: 1, name: "Default", mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
  new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
  rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
  lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
};

const SCHEMA = `
create table col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
create table notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
create table cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
create table revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
create table graves (usn integer not null, oid integer not null, type integer not null);
create index ix_notes_usn on notes (usn);
create index ix_cards_usn on cards (usn);
create index ix_revlog_usn on revlog (usn);
create index ix_cards_nid on cards (nid);
create index ix_cards_sched on cards (did, queue, due);
create index ix_revlog_cid on revlog (cid);
create index ix_notes_csum on notes (csum);
`;

export async function buildApkg(input: ExportInput, loadSql: LoadSql = defaultLoadSql): Promise<Uint8Array> {
  const now = Date.now();
  const seconds = Math.floor(now / 1000);
  const notes = toNotes(input);
  const reviewed = (card: FlashcardRecord): boolean => input.includeProgress && card.reviewCount > 0;
  // Review days are counted from here, so it must not lie after any of them.
  const firstDay = midnight(input.cards.filter(reviewed).reduce((low, card) => Math.min(low, card.dueAt), now));

  const deckIds = new Map<string, number>();
  for (const note of notes) {
    if (!deckIds.has(note.deck)) deckIds.set(note.deck, 1_000_000_000 + parseInt((await sha1(note.deck)).slice(0, 10), 16));
  }
  const decks = Object.fromEntries(
    [["Default", 1] as const, ...deckIds].map(([name, id]) => [id, deckJson(id, name, seconds)]),
  );
  const models = { [BASIC_TYPE]: noteType(BASIC_TYPE, false, seconds), [CLOZE_TYPE]: noteType(CLOZE_TYPE, true, seconds) };

  const SQL = await loadSql();
  const db = new SQL.Database();
  try {
    db.run(SCHEMA);
    db.run("insert into col values (1,?,?,?,11,0,0,0,?,?,?,?,'{}')", [
      Math.floor(firstDay / 1000), now, now,
      JSON.stringify({ curDeck: 1, activeDecks: [1], curModel: BASIC_TYPE, nextPos: notes.length + 1, sortType: "noteFld", sortBackwards: false, newSpread: 0, dueCounts: true, collapseTime: 1200, timeLim: 0, estTimes: true, addToCur: true }),
      JSON.stringify(models), JSON.stringify(decks), JSON.stringify({ 1: DECK_OPTIONS }),
    ]);

    const used = new Set<number>();
    const unique = (id: number): number => {
      while (used.has(id)) id += 1;
      used.add(id);
      return id;
    };
    db.run("begin");
    let position = 0;
    for (const note of notes) {
      const id = unique(1_000_000_000_000 + parseInt((await sha1(note.key)).slice(0, 10), 16));
      const sortText = note.fields[0].replace(/<[^>]*>/g, "");
      db.run("insert into notes values (?,?,?,?,-1,?,?,?,?,0,'')", [
        id,
        await guidOf(note),
        note.cloze ? CLOZE_TYPE : BASIC_TYPE,
        Math.floor(note.updatedAt / 1000),
        note.tags.length ? ` ${note.tags.join(" ")} ` : "",
        note.fields.join("\x1f"),
        sortText,
        parseInt((await sha1(sortText)).slice(0, 8), 16),
      ]);
      for (const { ord, card } of note.cards) {
        position += 1;
        // type, queue, due, ivl, factor, reps, lapses, left
        let schedule = [0, 0, position, 0, 0, 0, 0, 0];
        if (reviewed(card)) {
          const review = card.interval >= 1;
          schedule = [
            review ? 2 : 1,
            review ? 2 : 1,
            review ? Math.round((midnight(card.dueAt) - firstDay) / DAY_MS) : Math.floor(card.dueAt / 1000),
            review ? card.interval : 0,
            Math.round(card.ease * 1000),
            card.reviewCount,
            card.lapses ?? 0,
            review ? 0 : 1001,
          ];
        }
        db.run("insert into cards values (?,?,?,?,?,-1,?,?,?,?,?,?,?,?,0,0,0,'')", [
          unique(id + ord), id, deckIds.get(note.deck)!, ord, Math.floor(card.updatedAt / 1000), ...schedule,
        ]);
      }
    }
    db.run("commit");
    // An empty media map: the cards carry no pictures or sounds.
    return zipSync({ "collection.anki2": db.export(), media: strToU8("{}") });
  } finally {
    db.close();
  }
}
