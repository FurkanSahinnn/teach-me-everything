// How a real conflict (both sides changed since the last sync) is settled.
// The user picks this in Settings; `resolveConflict` in `decide.ts` applies it.

export type ConflictPolicy = "lww" | "always-disk" | "always-dexie";

export const CONFLICT_POLICIES: readonly ConflictPolicy[] = [
  "lww",
  "always-disk",
  "always-dexie",
];

export const DEFAULT_CONFLICT_POLICY: ConflictPolicy = "lww";

export function isConflictPolicy(value: unknown): value is ConflictPolicy {
  return (
    typeof value === "string" &&
    (CONFLICT_POLICIES as readonly string[]).includes(value)
  );
}
