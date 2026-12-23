import type { FlashcardRecord } from "@/lib/db/types";

type Item = { id: string; group: string | undefined };
type Group = { items: number[]; taken: number; /** Everything before this is used or in this group. */ skip: number };

/**
 * Cards made from one fill-in-the-blank text share their sentence, so seeing one
 * gives the next away. Reorders as little as possible so that they never follow
 * each other while there is another card to put between them. Linear: the queue
 * can hold every card of a library.
 */
export function spreadSiblings(order: string[], groupOf: (id: string) => string | undefined): string[] {
  const queue: Item[] = order.map((id) => ({ id, group: groupOf(id) }));
  const groups = new Map<string, Group>();
  queue.forEach(({ group }, at) => {
    if (!group) return;
    const entry = groups.get(group);
    if (entry) entry.items.push(at);
    else groups.set(group, { items: [at], taken: 0, skip: 0 });
  });

  // Groups by the number of cards they still have, to find the largest at once.
  const bySize: Set<string>[] = [];
  const sizeOf = (group: Group) => group.items.length - group.taken;
  const file = (name: string, size: number) => (bySize[size] ??= new Set()).add(name);
  for (const [name, group] of groups) file(name, sizeOf(group));
  let largest = bySize.length - 1;

  const used = new Array<boolean>(queue.length).fill(false);
  let head = 0;
  let last: string | undefined;

  /** The earliest card left that may follow `last`, else the earliest one. */
  function firstFitting(): number {
    while (used[head]) head += 1;
    if (!last || queue[head]!.group !== last) return head;
    const group = groups.get(last)!;
    let at = Math.max(group.skip, head);
    while (at < queue.length && (used[at] || queue[at]!.group === last)) at += 1;
    group.skip = at;
    return at < queue.length ? at : head;
  }

  const result: string[] = [];
  for (let remaining = queue.length; remaining > 0; remaining -= 1) {
    while (largest > 0 && !bySize[largest]?.size) largest -= 1;
    // A text holding more than half of what is left has to go now, or its cards
    // end up next to each other at the end. Only one text can hold that many.
    const major: string | undefined = largest * 2 > remaining ? bySize[largest]!.values().next().value : undefined;
    const forced = major !== undefined && major !== last ? groups.get(major)! : undefined;
    const at = forced ? forced.items[forced.taken]! : firstFitting();
    const { id, group: name } = queue[at]!;
    if (name) {
      const group = groups.get(name)!;
      bySize[sizeOf(group)]!.delete(name);
      group.taken += 1;
      file(name, sizeOf(group));
    }
    used[at] = true;
    result.push(id);
    last = name;
  }
  return result;
}

/** `spreadSiblings` for flashcard ids. */
export function spreadClozeSiblings(order: string[], cards: FlashcardRecord[]): string[] {
  // Usually a day's queue from a whole library: only look up the queued cards.
  const queued = new Set(order);
  const groups = new Map<string, string>();
  for (const card of cards) {
    // A backup restored as a copy repeats group ids across workspaces.
    if (card.cloze && queued.has(card.id)) groups.set(card.id, `${card.workspaceId}:${card.cloze.groupId}`);
  }
  return groups.size === 0 ? order : spreadSiblings(order, (id) => groups.get(id));
}
