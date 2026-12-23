import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
const listenMock = vi.fn();
const pushMock = vi.fn();
const toastMock = vi.fn();
const createNoteMock = vi.fn();
const listNotesMock = vi.fn();
const listWorkspacesMock = vi.fn();
let pathname = "/dashboard";

vi.mock("@tauri-apps/api/core", () => ({ invoke: (cmd: string) => invokeMock(cmd) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, handler: () => void) => listenMock(name, handler),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => pathname,
}));
vi.mock("@/lib/tauri/env", () => ({ isTauriEnv: () => true }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: toastMock }) }));
vi.mock("@/i18n/IntlProvider", () => ({
  useLocalePick: () => (_tr: string, en: string) => en,
}));
vi.mock("@/lib/db/notes", () => ({
  createNote: (input: unknown) => createNoteMock(input),
  listNotesByWorkspace: (id: string) => listNotesMock(id),
}));
vi.mock("@/lib/db/workspaces", () => ({
  listWorkspaces: (options?: unknown) => listWorkspacesMock(options),
}));

import { DeepLinkMount } from "./DeepLinkMount";

describe("DeepLinkMount", () => {
  beforeEach(() => {
    pathname = "/dashboard";
    invokeMock.mockReset().mockResolvedValue([]);
    listenMock.mockReset().mockResolvedValue(() => {});
    pushMock.mockReset();
    toastMock.mockReset();
    createNoteMock.mockReset().mockResolvedValue({ id: "note-new" });
    listNotesMock.mockReset().mockResolvedValue([]);
    listWorkspacesMock.mockReset().mockResolvedValue([
      { id: "ws-recent", name: "Fizik", archivedAt: null },
      { id: "ws-old", name: "Tarih", archivedAt: null },
    ]);
  });

  afterEach(() => cleanup());

  it("imports a file queued before the webview was listening, and opens it", async () => {
    invokeMock.mockResolvedValueOnce([{ name: "Kuantum.md", content: "gövde" }]);
    render(<DeepLinkMount />);

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/w/ws-recent/notes?id=note-new"));
    expect(invokeMock).toHaveBeenCalledWith("open_files_take");
    expect(createNoteMock).toHaveBeenCalledWith({
      workspaceId: "ws-recent",
      title: "Kuantum",
      content: "gövde",
    });
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining("Fizik") }),
    );
  });

  it("uses the current workspace for a file opened while running", async () => {
    pathname = "/w/ws-old/cards";
    render(<DeepLinkMount />);
    await waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));

    invokeMock.mockResolvedValueOnce([{ name: "a.markdown", content: "x" }]);
    (listenMock.mock.calls[0]?.[1] as () => void)();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/w/ws-old/notes?id=note-new"));
  });

  it("keeps a file in the archived workspace that is open, but never picks an archived one by itself", async () => {
    listWorkspacesMock.mockImplementation(async (options?: { includeArchived?: boolean }) =>
      [
        { id: "ws-archived", name: "Eski", archivedAt: 5 },
        { id: "ws-recent", name: "Fizik", archivedAt: null },
      ].filter((w) => options?.includeArchived || w.archivedAt === null),
    );
    pathname = "/w/ws-archived";
    invokeMock.mockResolvedValueOnce([{ name: "a.md", content: "x" }]);
    render(<DeepLinkMount />);
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/w/ws-archived/notes?id=note-new"));

    cleanup();
    pathname = "/dashboard";
    invokeMock.mockResolvedValueOnce([{ name: "b.md", content: "y" }]);
    render(<DeepLinkMount />);
    await waitFor(() => expect(pushMock).toHaveBeenLastCalledWith("/w/ws-recent/notes?id=note-new"));
  });

  it("reopens the note instead of duplicating an unchanged file", async () => {
    listNotesMock.mockResolvedValueOnce([{ id: "note-1", title: "a", content: "x" }]);
    invokeMock.mockResolvedValueOnce([{ name: "a.md", content: "x" }]);
    render(<DeepLinkMount />);

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/w/ws-recent/notes?id=note-1"));
    expect(createNoteMock).not.toHaveBeenCalled();
  });

  it("tells the user why a file could not be imported", async () => {
    invokeMock.mockResolvedValueOnce([{ name: "big.md", error: "too_large" }]);
    render(<DeepLinkMount />);

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", description: expect.stringContaining("big.md") }),
      ),
    );
    expect(createNoteMock).not.toHaveBeenCalled();
  });

  it("asks for a workspace when there is none", async () => {
    listWorkspacesMock.mockResolvedValue([]);
    invokeMock.mockResolvedValueOnce([{ name: "a.md", content: "x" }]);
    render(<DeepLinkMount />);

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ variant: "warn" })),
    );
    expect(createNoteMock).not.toHaveBeenCalled();
  });
});
