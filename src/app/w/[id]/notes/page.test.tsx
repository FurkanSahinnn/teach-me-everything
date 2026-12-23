// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type { EditorView } from "@codemirror/view";
import NotesPage from "./page";

const nav = vi.hoisted(() => ({ search: "id=a" }));
const data = vi.hoisted(() => ({ note: undefined as unknown, updateNote: vi.fn(async () => {}) }));
const stable = vi.hoisted(() => ({
  router: { replace: () => {}, push: () => {} },
  t: Object.assign((key: string) => key, { raw: () => ({}) }),
  toast: { toast: () => "" },
  empty: [] as never[],
}));

vi.mock("next/navigation", () => ({
  notFound: () => {},
  useRouter: () => stable.router,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("next-intl", () => ({ useTranslations: () => stable.t }));
vi.mock("@/lib/utils/route-params", () => ({ useRouteParams: () => ({ id: "ws" }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => stable.toast }));
vi.mock("@/lib/db/hooks", () => ({
  useWorkspace: () => ({ id: "ws", name: "Ders" }),
  useNotesByWorkspace: () => stable.empty,
  useSources: () => stable.empty,
  useConceptsByWorkspace: () => stable.empty,
  useNote: () => data.note,
}));
vi.mock("@/lib/db/notes", () => ({ createNote: vi.fn(), updateNote: data.updateNote }));
vi.mock("@/components/shell/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/notes/NoteTree", () => ({ NoteTree: () => null }));
vi.mock("@/components/notes/TagPanel", () => ({ TagPanel: () => null }));
vi.mock("@/components/notes/BacklinksPanel", () => ({ BacklinksPanel: () => null }));
vi.mock("@/components/notes/OutlinePanel", () => ({ OutlinePanel: () => null }));
vi.mock("@/components/notes/EmbedAsSourceButton", () => ({ EmbedAsSourceButton: () => null }));
vi.mock("@/components/notes/EmbedAsSourceMenu", () => ({ EmbedAsSourceMenu: () => null }));
vi.mock("@/components/notes/layout/NoteHeader", () => ({ NoteHeader: () => null }));
vi.mock("@/components/notes/layout/PaneResizer", () => ({ PaneResizer: () => null }));
vi.mock("@/components/obsidian/ObsidianImport", () => ({ ObsidianImport: () => null }));
vi.mock("@/components/obsidian/VaultLinks", () => ({ useVaultLinks: () => null }));

const note = (id: string, content: string) => ({
  id, workspaceId: "ws", title: id, path: `${id}.md`, folderId: null, content,
  tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
});

function editor(): EditorView {
  return (window as unknown as { __tmeEditorView: EditorView }).__tmeEditorView;
}

beforeEach(() => {
  // CodeMirror measures text; jsdom has no layout.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("NotesPage autosave target", () => {
  it("saves an edit to the note it was typed in when the user switches notes before autosave", async () => {
    nav.search = "id=a";
    data.note = note("a", "# A\n");
    const view = render(<NotesPage />);
    act(() => {
      editor().dispatch({ changes: { from: editor().state.doc.length, insert: "typed in A" } });
    });

    // The URL moves first; Dexie's live query still returns note A for a render.
    nav.search = "id=b";
    view.rerender(<NotesPage />);
    data.note = note("b", "# B\n");
    view.rerender(<NotesPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(data.updateNote.mock.calls).toEqual([["a", { content: "# A\ntyped in A" }]]);
    expect(editor().state.doc.toString()).toBe("# B\n");
  });
});
