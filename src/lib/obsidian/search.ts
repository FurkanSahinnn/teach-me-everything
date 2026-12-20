import type { NoteRecord } from "@/lib/db/types";
import { frontmatterLineCount } from "./markdown";
import type { Passage, Scope } from "./types";

export type { Passage, Scope } from "./types";

export function inScope(n: NoteRecord, s: Scope) {
  return n.obsidian?.vaultId === s.vaultId && !n.obsidian.missing &&
    (!s.folder || n.obsidian.path.startsWith(s.folder + "/")) &&
    (!s.ids.length || s.ids.includes(n.id));
}

function words(text: string) {
  return new Set(text.normalize("NFC").toLowerCase().replace(/i\u0307/g, "i").match(/[\p{L}\d]{2,}/gu) ?? []);
}

const stop = new Set("ne nasıl nedir neden mı mi olan ile ve bir için hangi hakkında bana bu the for what how why does did is to of in an and are this that".split(" "));

export type PassageOptions = {
  /** Leave out the YAML properties block; the remaining lines keep their numbers. */
  skipFrontmatter?: boolean;
};

/** Splits a note into ~1000-character passages with their 0-based starting line. */
export function notePassages(n: NoteRecord, { skipFrontmatter = false }: PassageOptions = {}): Passage[] {
  const out: Passage[] = [];
  const path = n.obsidian?.path ?? n.path;
  const skip = skipFrontmatter ? frontmatterLineCount(n.content) : 0;
  let text = "";
  let line = 0;
  function flush() {
    if (text.trim()) out.push({ id: n.id, path, line, text: text.trim() });
    text = "";
  }
  for (const [i, raw] of n.content.split(/\r?\n/).entries()) {
    if (i < skip) continue;
    if (!raw.trim() || text.length + raw.length > 1000 || /^#\s/.test(raw)) flush();
    for (let j = 0; j < raw.length; j += 1000) {
      if (!text) line = i;
      text += raw.slice(j, j + 1000) + "\n";
      if (text.length >= 1000) flush();
    }
  }
  flush();
  return out;
}

// Session-only lexical index. Identical passages reuse their token sets
// even when insertions elsewhere in the file shifted their line numbers.
export class LocalIndex {
  private terms = new Map<string, Set<string>>();
  search(notes: NoteRecord[], scope: Scope, query: string): Passage[] {
    const keys = Array.from(words(query)).filter((w) => !stop.has(w));
    const next = new Map<string, Set<string>>();
    const hits: { p: Passage; score: number }[] = [];
    for (const n of notes) {
      if (!inScope(n, scope)) continue;
      for (const p of notePassages(n)) {
        const terms = this.terms.get(p.text) ?? words(p.text);
        next.set(p.text, terms);
        let score = 0;
        for (const key of keys) {
          if (terms.has(key)) score += 2;
          else if (key.length >= 4 && [...terms].some((t) => t.startsWith(key) || (t.length >= 4 && key.startsWith(t)))) score++;
        }
        if (score) hits.push({ p, score });
      }
    }
    this.terms = next;
    return hits.sort((a,b) => b.score - a.score).slice(0, 6).map(({p}) => p);
  }
}
