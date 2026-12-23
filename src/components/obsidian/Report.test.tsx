import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { db } from "@/lib/db/schema";
import { createWorkspace } from "@/lib/db/workspaces";
import { History } from "./Report";

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

beforeEach(async () => {
  await db.delete();
  await db.open();
  await createWorkspace({ name: "test", id: "ws", initials: "T", color: "#000" });
});
afterEach(async () => { cleanup(); await db.delete(); });

it("formats dates in the interface language", async () => {
  const format = vi.spyOn(Date.prototype, "toLocaleString");
  await db.obsidianRuns.add({
    id: "or", workspaceId: "ws", vaultId: "gone", name: "Kasa", startedAt: 1, status: "done",
    added: [], updated: [], skipped: [], issues: [],
  });
  render(<History workspaceId="ws" />);
  await screen.findByText("Kasa");
  expect(format).toHaveBeenCalledWith("en");
  format.mockRestore();
});

it("says a connected vault's vanished files are no longer in the source folder", async () => {
  await db.obsidianVaults.add({
    id: "ov", workspaceId: "ws", name: "Kasa", sourceKey: "k", root: "D:/Kasa", linked: true, lastSync: 1,
    missing: ["Fizik/eski.md"], selection: { excluded: [], attachments: true },
  });
  await db.obsidianRuns.add({
    id: "or", workspaceId: "ws", vaultId: "ov", name: "Kasa", startedAt: 1, status: "done",
    added: [], updated: [], skipped: [], issues: [],
  });

  render(<History workspaceId="ws" />);

  expect(await screen.findByText("No longer in the source folder · Fizik/eski.md")).toBeInTheDocument();
  expect(screen.queryByText(/Missing from selection/)).not.toBeInTheDocument();
});
