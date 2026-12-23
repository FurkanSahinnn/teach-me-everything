import { deleteMessage } from "@/lib/db/chats";
import type { ChatMessageRecord } from "@/lib/db/types";

/** The messages to show: the answer being replaced is hidden, not yet deleted. */
export function visibleMessages(
  messages: ChatMessageRecord[],
  status: { kind: string; replacing?: readonly string[] },
): ChatMessageRecord[] {
  const hidden = status.kind === "streaming" ? status.replacing : undefined;
  return hidden ? messages.filter((m) => !hidden.includes(m.id)) : messages;
}

const remove = (ids: readonly string[]): Promise<unknown> => Promise.all(ids.map((id) => deleteMessage(id)));

/**
 * Keeps the old answer of a retried turn until the new one is complete.
 * `staleIds` is undefined for a normal turn, and then nothing is ever deleted.
 * A turn that is never committed, including one that throws, removes only the
 * rows it created itself.
 */
export function createRetryTurn(staleIds: readonly string[] | undefined) {
  const created: string[] = [];
  let committed = false;
  const discard = async (): Promise<void> => {
    if (staleIds) await remove(created.splice(0));
  };
  return {
    replacing: staleIds ? { replacing: staleIds } : {},
    track<T extends { id: string }>(row: T): T {
      created.push(row.id);
      return row;
    },
    async commit(): Promise<void> {
      committed = true;
      if (staleIds) await remove(staleIds);
    },
    discard,
    async guard(task: () => Promise<void>): Promise<void> {
      try {
        await task();
      } finally {
        if (!committed) await discard();
      }
    },
  };
}
