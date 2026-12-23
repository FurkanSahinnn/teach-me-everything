import { buildTodayQueue, type TodayQueue, type TodayQueueInput } from "./today-queue";

export type TodayData = Pick<TodayQueueInput, "workspaces" | "cards" | "reviewed">;
type Limits = TodayQueueInput["limits"];

// Time changes the queue only at midnight and when a seen card becomes due.
type Built = { limits: Limits; from: number; until: number; queue: TodayQueue };
const built = new WeakMap<TodayData, Built>();

/** `buildTodayQueue`, run again only when its result can differ. */
export function memoTodayQueue(data: TodayData, limits: Limits, now: number): TodayQueue {
  const last = built.get(data);
  if (last && last.limits === limits && now >= last.from && now < last.until) return last.queue;

  const day = new Date(now);
  let from = day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + 1);
  let until = day.getTime();
  for (const card of data.cards) {
    if (card.reviewCount === 0) continue;
    if (card.dueAt > now) until = Math.min(until, card.dueAt);
    else from = Math.max(from, card.dueAt);
  }
  const queue = buildTodayQueue({ ...data, limits, now });
  built.set(data, { limits, from, until, queue });
  return queue;
}
