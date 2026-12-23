import { describe, expect, it } from "vitest";
import { spreadSiblings } from "./siblings";

const group = (id: string) => (id.startsWith("x") ? "x" : id.startsWith("y") ? "y" : undefined);
const spread = (ids: string[]) => spreadSiblings(ids, group);

describe("spreadSiblings", () => {
  it("keeps an order in which no two cards of one text touch", () => {
    expect(spread(["x1", "a", "x2", "b"])).toEqual(["x1", "a", "x2", "b"]);
  });

  it("puts another card between two cards of one text", () => {
    expect(spread(["x1", "x2", "a", "b"])).toEqual(["x1", "a", "x2", "b"]);
  });

  it("starts with the other card when that is the only way to separate them", () => {
    expect(spread(["a", "x1", "x2"])).toEqual(["x1", "a", "x2"]);
  });

  it("alternates two texts with each other", () => {
    expect(spread(["x1", "x2", "y1", "y2"])).toEqual(["x1", "y1", "x2", "y2"]);
  });

  it("keeps every card when there is nothing to put between them", () => {
    expect(spread(["x1", "x2", "x3"])).toEqual(["x1", "x2", "x3"]);
    expect(spread(["x1", "x2", "x3", "a"])).toEqual(["x1", "a", "x2", "x3"]);
  });
});

/** The straightforward quadratic version, as the reference for the outcome. */
function reference(order: string[], groupOf: (id: string) => string | undefined): string[] {
  const pending = order.map((id) => ({ id, group: groupOf(id) }));
  const result: string[] = [];
  let last: string | undefined;
  while (pending.length > 0) {
    const fits = (item: { group: string | undefined }) => !item.group || item.group !== last;
    const count = (name: string) => pending.filter((item) => item.group === name).length;
    let at = pending.findIndex((item) => item.group !== undefined && fits(item) && count(item.group) * 2 > pending.length);
    if (at === -1) at = pending.findIndex(fits);
    const next = pending.splice(Math.max(0, at), 1)[0]!;
    result.push(next.id);
    last = next.group;
  }
  return result;
}

describe("spreadSiblings on long queues", () => {
  it("gives the same order as the straightforward version on many mixed queues", () => {
    let seed = 7;
    const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
    for (let run = 0; run < 400; run++) {
      const groups = 1 + random(5);
      const loose = random(4);
      const ids = Array.from({ length: random(40) }, (_, at) => (random(loose + 1) ? `a${at}` : `g${random(groups)}-${at}`));
      const groupOf = (id: string) => (id.startsWith("g") ? id.split("-")[0] : undefined);
      expect(spreadSiblings(ids, groupOf)).toEqual(reference(ids, groupOf));
    }
  });

  it("separates every pair in a queue of 20000 and moves only what it must", () => {
    const ids = Array.from({ length: 20_000 }, (_, at) => `c${at}`);
    const groupOf = (id: string) => {
      const at = Number(id.slice(1));
      return at % 20 < 2 ? `g${Math.floor(at / 20)}` : undefined;
    };
    const result = spreadSiblings(ids, groupOf);

    expect(new Set(result).size).toBe(ids.length);
    expect(result.some((id, at) => at > 0 && groupOf(id) !== undefined && groupOf(id) === groupOf(result[at - 1]!))).toBe(false);
    expect(result.slice(0, 4)).toEqual(["c0", "c2", "c1", "c3"]);
  });
});
