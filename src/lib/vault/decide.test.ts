import { describe, expect, it } from "vitest";
import { decide, resolveConflict, type SyncAction, type SyncState } from "./decide";

type Row = [string, { base: string; state: SyncState } | null, string | null, string | null, SyncAction];

const linked = { base: "b", state: "linked" as const };
const detached = { base: "b", state: "detached" as const };

const TABLE: Row[] = [
  ["new note, no file", null, "a", null, "write"],
  ["new note, identical file", null, "a", "a", "adopt"],
  ["new note, different file", null, "a", "d", "split"],
  ["unknown file", null, null, "d", "import-new"],
  ["nothing anywhere", null, null, null, "nothing"],
  ["unchanged", linked, "b", "b", "nothing"],
  ["app changed", linked, "a", "b", "write"],
  ["disk changed", linked, "b", "d", "import"],
  ["both changed the same way", linked, "x", "x", "rebase"],
  ["both changed differently", linked, "a", "d", "conflict"],
  ["file removed", linked, "b", null, "detach"],
  ["file removed and note edited", linked, "a", null, "detach"],
  ["detached, unchanged", detached, "b", null, "nothing"],
  ["detached, edited", detached, "a", null, "write"],
  ["detached, file back unchanged", detached, "b", "b", "rebase"],
  ["detached, file back changed", detached, "b", "d", "import"],
  ["detached, both differ", detached, "a", "d", "conflict"],
  ["detached, only app differs", detached, "a", "b", "write"],
  ["note gone", linked, null, "b", "nothing"],
];

describe("decide", () => {
  it.each(TABLE)("%s", (_name, link, note, disk, expected) => {
    expect(decide({ link: link && { baseHash: link.base, state: link.state }, noteHash: note, diskHash: disk })).toBe(expected);
  });
});

describe("resolveConflict", () => {
  it.each([
    ["lww", 2000, 1000, "disk", "copy"],
    ["lww", 1000, 1000, "disk", "copy"],
    ["lww", 500, 1000, "app", "copy"],
    ["lww", null, 1000, "disk", "copy"],
    ["always-disk", 500, 1000, "disk", "undo"],
    ["always-dexie", 2000, 1000, "app", "undo"],
  ] as const)("%s disk=%s app=%s -> %s wins, loser kept by %s", (policy, diskMtimeMs, noteUpdatedAt, winner, keep) => {
    expect(resolveConflict(policy, diskMtimeMs, noteUpdatedAt)).toEqual({ winner, keep });
  });
});
