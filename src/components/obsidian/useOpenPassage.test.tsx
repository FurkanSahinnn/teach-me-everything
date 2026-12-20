import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { NoteRecord } from "@/lib/db/types";
import type { Passage } from "@/lib/obsidian/types";
import { useOpenPassage, type OpenPassageCopy } from "./useOpenPassage";

const push = vi.fn();
const toast = vi.fn();
const getNote = vi.fn<(id: string) => Promise<NoteRecord | undefined>>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/db/notes", () => ({ getNote: (id: string) => getNote(id) }));

const passage: Passage = { id: "fizik", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi" };
function note(content: string, workspaceId = "ws"): NoteRecord {
  return { id: "fizik", workspaceId, title: "Giriş", path: "Giriş", content, folderId: null, tags: [], wikilinks: [], createdAt: 1, updatedAt: 1 };
}

beforeEach(() => {
  push.mockReset();
  toast.mockReset();
  getNote.mockReset();
});
afterEach(cleanup);

describe("useOpenPassage", () => {
  it("opens the note at the excerpt's current line", async () => {
    getNote.mockResolvedValue(note("# Özet\n\nYeni\n\nFoton enerjisi"));
    const { result } = renderHook(() => useOpenPassage("ws"));

    result.current(passage);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/w/ws/notes?id=fizik&line=4"));
    expect(toast).not.toHaveBeenCalled();
  });

  it("opens a changed note at the saved line and says so", async () => {
    getNote.mockResolvedValue(note("Tamamen farklı"));
    const { result } = renderHook(() => useOpenPassage("ws"));

    result.current(passage);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/w/ws/notes?id=fizik&line=2"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("changed") }));
  });

  it("explains instead of navigating when the note is gone", async () => {
    getNote.mockResolvedValue(undefined);
    const { result } = renderHook(() => useOpenPassage("ws"));

    result.current(passage);

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("no longer") })));
    expect(push).not.toHaveBeenCalled();
  });

  it("explains instead of throwing when the note cannot be read", async () => {
    getNote.mockRejectedValue(new Error("database closed"));
    const { result } = renderHook(() => useOpenPassage("ws"));

    expect(() => result.current(passage)).not.toThrow();

    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(push).not.toHaveBeenCalled();
  });

  it("uses the caller's wording for a missing note", async () => {
    getNote.mockResolvedValue(undefined);
    const copy: OpenPassageCopy = { missing: ["Not silindi.", "Note removed."], changed: ["Değişti.", "Changed."] };
    const { result } = renderHook(() => useOpenPassage("ws", copy));

    result.current(passage);

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Note removed." })));
  });
});
