import { expect, it } from "vitest";
import { conflictStamp } from "./conflict-label";

it("builds a stamp that is safe in a file name", () => {
  expect(conflictStamp(new Date(2026, 0, 5, 9, 3))).toBe("05.01.2026 09.03");
});
