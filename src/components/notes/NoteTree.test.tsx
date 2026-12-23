import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import { NoteTree } from "./NoteTree";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
const repo = vi.hoisted(() => ({
  createNoteFolder: vi.fn(), createNote: vi.fn(), deleteNote: vi.fn(), deleteNoteFolder: vi.fn(), rename: vi.fn(),
}));
vi.mock("@/lib/db/note-folders", () => ({
  createNoteFolder: repo.createNoteFolder,
  deleteNoteFolder: repo.deleteNoteFolder,
  renameNoteFolder: vi.fn(),
  moveNoteFolder: vi.fn(),
}));
vi.mock("@/lib/db/notes", () => ({ createNote: repo.createNote, deleteNote: repo.deleteNote, moveNote: vi.fn() }));
vi.mock("@/lib/notes/wikilink-rename", () => ({ renameNoteTitleWithSweep: repo.rename }));

const folders: NoteFolderRecord[] = [
  { id: "plain", workspaceId: "ws", parentId: null, name: "Ders", path: "Ders", createdAt: 1 },
  { id: "vault", workspaceId: "ws", parentId: null, name: "Kasa", path: "Kasa", createdAt: 1, obsidianVaultId: "v" },
];
const notes: NoteRecord[] = [{
  id: "free", workspaceId: "ws", folderId: null, title: "Serbest", path: "Serbest.md", content: "# Serbest",
  tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
}, {
  id: "linked", workspaceId: "ws", folderId: null, title: "Bağlı", path: "Bağlı", content: "Foton",
  tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
  obsidian: { vaultId: "v", runId: "r", path: "Bağlı.md", hash: "h", aliases: [], refs: [], linked: true },
}];

vi.mock("@/lib/db/hooks", () => ({
  useNoteFoldersByWorkspace: () => folders,
  useNotesByWorkspace: () => notes,
  useNoteSourcesByWorkspace: () => new Map(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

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

describe("NoteTree keyboard", () => {
  it("opens a focused note with Enter and Space", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    render(<NoteTree workspaceId="ws" onSelectNote={open} />);
    const row = screen.getByRole("treeitem", { name: "Serbest" });
    row.focus();
    expect(row).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(open.mock.calls).toEqual([["free"], ["free"]]);
  });

  it("expands and collapses a folder and moves between rows with the arrows", async () => {
    const user = userEvent.setup();
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);
    const folder = screen.getByRole("treeitem", { name: "Ders" });
    folder.focus();
    await user.keyboard("{Enter}");
    expect(folder).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{ArrowLeft}");
    expect(folder).toHaveAttribute("aria-expanded", "false");
    await user.keyboard("{ArrowRight}");
    expect(folder).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{ArrowLeft}{ArrowDown}");
    expect(screen.getByRole("treeitem", { name: "Kasa" })).toHaveFocus();
  });
});

describe("NoteTree new folder", () => {
  it("names the folder inline, without window.prompt", async () => {
    const user = userEvent.setup();
    const prompt = vi.spyOn(window, "prompt");
    repo.createNoteFolder.mockResolvedValue({ id: "made" });
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);

    await user.click(screen.getByTestId("note-tree-new-folder"));
    await user.clear(screen.getByTestId("tree-rename-input"));
    await user.type(screen.getByTestId("tree-rename-input"), "Fizik{Enter}");

    expect(prompt).not.toHaveBeenCalled();
    expect(repo.createNoteFolder.mock.calls).toEqual([[{ workspaceId: "ws", parentId: null, name: "Fizik" }]]);
    expect(screen.queryByTestId("tree-rename-input")).toBeNull();
  });

  it("creates nothing when cancelled with Escape", async () => {
    const user = userEvent.setup();
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);
    await user.click(screen.getByTestId("note-tree-new-folder"));
    await user.keyboard("{Escape}");
    expect(repo.createNoteFolder).not.toHaveBeenCalled();
    expect(screen.queryByTestId("tree-rename-input")).toBeNull();
  });
});

describe("NoteTree failures", () => {
  const failed = () => expect.objectContaining({ variant: "error", description: "quota" });

  it("reports a failed note creation", async () => {
    const user = userEvent.setup();
    repo.createNote.mockRejectedValue(new Error("quota"));
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);
    await user.click(screen.getByTestId("note-tree-new-note"));
    expect(toast).toHaveBeenCalledWith(failed());
  });

  it("reports a failed rename", async () => {
    const user = userEvent.setup();
    repo.rename.mockRejectedValue(new Error("quota"));
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);
    await user.click(screen.getByTestId("tree-menu-free"));
    await user.click(screen.getByRole("menuitem", { name: "rename" }));
    await user.type(screen.getByTestId("tree-rename-input"), "Yeni{Enter}");
    expect(toast).toHaveBeenCalledWith(failed());
  });

  it("reports a failed delete", async () => {
    const user = userEvent.setup();
    repo.deleteNote.mockRejectedValue(new Error("quota"));
    render(<NoteTree workspaceId="ws" onSelectNote={() => {}} />);
    await user.click(screen.getByTestId("tree-menu-free"));
    await user.click(screen.getByRole("menuitem", { name: "delete" }));
    await user.click(screen.getByTestId("delete-note-confirm"));
    expect(toast).toHaveBeenCalledWith(failed());
  });
});
