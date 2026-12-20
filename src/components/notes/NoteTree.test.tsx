import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import { NoteTree } from "./NoteTree";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const folders: NoteFolderRecord[] = [
  { id: "plain", workspaceId: "ws", parentId: null, name: "Ders", path: "Ders", createdAt: 1 },
  { id: "vault", workspaceId: "ws", parentId: null, name: "Kasa", path: "Kasa", createdAt: 1, obsidianVaultId: "v" },
];
const notes: NoteRecord[] = [{
  id: "linked", workspaceId: "ws", folderId: null, title: "Bağlı", path: "Bağlı", content: "Foton",
  tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
  obsidian: { vaultId: "v", runId: "r", path: "Bağlı.md", hash: "h", aliases: [], refs: [], linked: true },
}];

vi.mock("@/lib/db/hooks", () => ({
  useNoteFoldersByWorkspace: () => folders,
  useNotesByWorkspace: () => notes,
  useNoteSourcesByWorkspace: () => new Map(),
}));

afterEach(cleanup);

function menuActions(): string[] {
  const menu = screen.queryByTestId("note-tree-context-menu");
  if (!menu) return [];
  return within(menu).getAllByRole("menuitem").map((item) => item.getAttribute("data-action") ?? "");
}

describe("NoteTree folder menu", () => {
  it("offers study material from an ordinary folder next to the usual actions", async () => {
    const user = userEvent.setup();
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);

    await user.pointer({ keys: "[MouseRight]", target: screen.getByText("Ders") });

    expect(menuActions()).toEqual(["new_note", "new_folder", "study", "rename", "delete"]);
  });

  it("offers only study material on a read-only vault folder, from right-click and from the menu button", async () => {
    const user = userEvent.setup();
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);

    await user.pointer({ keys: "[MouseRight]", target: screen.getByText("Kasa") });
    expect(menuActions()).toEqual(["study"]);

    await user.keyboard("{Escape}");
    await user.click(screen.getByTestId("tree-menu-vault"));
    expect(menuActions()).toEqual(["study"]);
  });

  it("opens no rename or delete menu from the menu button of a read-only vault note", async () => {
    const user = userEvent.setup();
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);

    await user.click(screen.getByTestId("tree-menu-linked"));

    expect(menuActions()).toEqual([]);
  });
});
