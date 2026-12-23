"use client";

import { liveQuery, type Subscription } from "dexie";
import { useCallback, useSyncExternalStore } from "react";
import { useCurrentTime } from "@/hooks/useCurrentTime";
import { countReviewsForDay } from "@/lib/db/flashcards";
import { db } from "@/lib/db/schema";
import type { FlashcardRecord, WorkspaceRecord } from "@/lib/db/types";
import { listWorkspaces } from "@/lib/db/workspaces";
import { usePrefs } from "@/stores/prefs";
import { memoTodayQueue } from "./today-memo";
import type { TodayQueue } from "./today-queue";

export type TodayReviewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; workspaces: WorkspaceRecord[]; cards: FlashcardRecord[]; queue: TodayQueue };

type Data =
  | { workspaces: WorkspaceRecord[]; cards: FlashcardRecord[]; reviewed: Record<string, { due: number; fresh: number }> }
  | { error: string };

async function load(dayStart: number, workspaceId: string | undefined): Promise<Data> {
  try {
    const workspaces = (await listWorkspaces()).filter((entry) => !workspaceId || entry.id === workspaceId);
    const cards = workspaceId
      ? await db.flashcards.where("workspaceId").equals(workspaceId).toArray()
      : await db.flashcards.toArray();
    const reviewed = Object.fromEntries(await Promise.all(
      workspaces.map(async ({ id }) => [id, await countReviewsForDay(id, dayStart)] as const),
    ));
    return { workspaces, cards, reviewed };
  } catch (error) {
    return { error: String(error) };
  }
}

type Store = { value: Data | undefined; listeners: Set<() => void>; subscription?: Subscription };

// One read per page however many components ask: every workspace card shows a count.
const stores = new Map<string, Store>();

function subscribeStore(key: string, read: () => Promise<Data>, listener: () => void): () => void {
  let store = stores.get(key);
  if (!store) {
    const created: Store = { value: undefined, listeners: new Set() };
    stores.set(key, created);
    created.subscription = liveQuery(read).subscribe((value) => {
      created.value = value;
      for (const notify of created.listeners) notify();
    });
    store = created;
  }
  const active = store;
  active.listeners.add(listener);
  return () => {
    active.listeners.delete(listener);
    if (active.listeners.size > 0) return;
    active.subscription?.unsubscribe();
    stores.delete(key);
  };
}

/**
 * What a review session would offer. `workspaceId` reads that workspace only;
 * `paused` reads nothing, so a running session is not slowed by every rating.
 */
export function useTodayReview({ workspaceId, paused = false }: { workspaceId?: string; paused?: boolean } = {}): TodayReviewState {
  const now = useCurrentTime(15_000);
  const limits = usePrefs((state) => state.srs);
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const key = paused ? "" : `${dayStart}:${workspaceId ?? ""}`;
  const subscribe = useCallback(
    (listener: () => void) => key ? subscribeStore(key, () => load(dayStart, workspaceId), listener) : () => {},
    [key, dayStart, workspaceId],
  );
  const data = useSyncExternalStore(subscribe, () => stores.get(key)?.value, () => undefined);

  if (!data) return { status: "loading" };
  if ("error" in data) return { status: "error", message: data.error };
  return { status: "ready", workspaces: data.workspaces, cards: data.cards, queue: memoTodayQueue(data, limits, now) };
}
