/**
 * Bringing a note that changed outside its open editor (tree rename, vault
 * sync, another view) into that editor without losing either side.
 */

/** A replacement of `[from, to)`, in the shape CodeMirror's `changes` takes. */
export type TextChange = { from: number; to: number; insert: string };

type Hunk = { start: number; end: number; lines: string[] };

const H1_RE = /^[ \t]*#[ \t]+.*$/m;
// Past this the line table costs too much; the differing middle is one hunk.
const MAX_LCS_CELLS = 4_000_000;

// Lines keep their newline, so joining them gives the text back exactly.
const splitLines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** Line hunks that turn `base` into `other`, in `base` line numbers. */
function lineHunks(base: string[], other: string[]): Hunk[] {
  let head = 0;
  while (head < base.length && head < other.length && base[head] === other[head]) head++;
  let tail = 0;
  while (
    tail < base.length - head &&
    tail < other.length - head &&
    base[base.length - 1 - tail] === other[other.length - 1 - tail]
  ) tail++;
  const a = base.slice(head, base.length - tail);
  const b = other.slice(head, other.length - tail);
  if (a.length === 0 && b.length === 0) return [];
  if (a.length === 0 || b.length === 0 || a.length * b.length > MAX_LCS_CELLS) {
    return [{ start: head, end: head + a.length, lines: b }];
  }

  const width = b.length + 1;
  const common = new Uint32Array((a.length + 1) * width);
  const at = (i: number, j: number): number => common[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }

  const hunks: Hunk[] = [];
  let open: Hunk | null = null;
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      open = null;
      i++;
      j++;
      continue;
    }
    if (!open) {
      open = { start: head + i, end: head + i, lines: [] };
      hunks.push(open);
    }
    if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
      i++;
      open.end = head + i;
    } else {
      open.lines.push(b[j]!);
      j++;
    }
  }
  return hunks;
}

/** The smallest edits that turn `current` into `next`, so cursor and undo survive. */
export function docChanges(current: string, next: string): TextChange[] {
  const lines = splitLines(current);
  const offsets = [0];
  for (const line of lines) offsets.push(offsets[offsets.length - 1]! + line.length);

  return lineHunks(lines, splitLines(next)).map((hunk) => {
    let from = offsets[hunk.start]!;
    let to = offsets[hunk.end]!;
    let insert = hunk.lines.join("");
    let head = 0;
    while (head < insert.length && from + head < to && current[from + head] === insert[head]) head++;
    from += head;
    insert = insert.slice(head);
    let tail = 0;
    while (tail < insert.length && to - tail > from && current[to - 1 - tail] === insert[insert.length - 1 - tail]) tail++;
    to -= tail;
    return { from, to, insert: insert.slice(0, insert.length - tail) };
  });
}

const overlaps = (a: Hunk, b: Hunk): boolean => a.start === b.start || (a.start < b.end && b.start < a.end);

/**
 * Three-way line merge of the user's unsaved text (`ours`) with an external
 * version (`theirs`), both derived from `base`. Where they touch the same lines
 * the user's text wins and `conflict` is true, so the caller can keep the other
 * version. A changed H1 is always applied: saving the old one would silently
 * undo a rename.
 */
export function mergeExternalEdit(base: string, ours: string, theirs: string): { text: string; conflict: boolean } {
  const oldTitle = H1_RE.exec(base)?.[0];
  const newTitle = H1_RE.exec(theirs)?.[0];
  if (oldTitle !== undefined && newTitle !== undefined && oldTitle !== newTitle) {
    base = base.replace(H1_RE, () => newTitle);
    ours = ours.replace(H1_RE, () => newTitle);
  }

  const baseLines = splitLines(base);
  const mine = lineHunks(baseLines, splitLines(ours));
  let conflict = false;
  const applied = [...mine];
  for (const hunk of lineHunks(baseLines, splitLines(theirs))) {
    const clash = mine.filter((m) => overlaps(m, hunk));
    if (clash.length === 0) applied.push(hunk);
    else if (!clash.some((m) => m.start === hunk.start && m.end === hunk.end && m.lines.join("") === hunk.lines.join(""))) {
      conflict = true;
    }
  }
  // At one position an insertion goes before the replacement that starts there.
  applied.sort((a, b) => a.start - b.start || a.end - b.end);

  let text = "";
  let at = 0;
  for (const hunk of applied) {
    text += baseLines.slice(at, hunk.start).join("") + hunk.lines.join("");
    at = hunk.end;
  }
  return { text: text + baseLines.slice(at).join(""), conflict };
}
