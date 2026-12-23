import { describe, expect, it } from "vitest";
import {
  CONFLICT_POLICIES,
  DEFAULT_CONFLICT_POLICY,
  isConflictPolicy,
} from "./conflict-policy";

describe("vault/conflict-policy constants", () => {
  it("lists all three policies in a stable order", () => {
    expect([...CONFLICT_POLICIES]).toEqual(["lww", "always-disk", "always-dexie"]);
  });

  it("defaults to lww", () => {
    expect(DEFAULT_CONFLICT_POLICY).toBe("lww");
  });

  it("isConflictPolicy gates string values", () => {
    expect(isConflictPolicy("lww")).toBe(true);
    expect(isConflictPolicy("always-disk")).toBe(true);
    expect(isConflictPolicy("always-dexie")).toBe(true);
    expect(isConflictPolicy("prompt")).toBe(false);
    expect(isConflictPolicy("")).toBe(false);
    expect(isConflictPolicy(null)).toBe(false);
    expect(isConflictPolicy(undefined)).toBe(false);
    expect(isConflictPolicy(42)).toBe(false);
  });
});
