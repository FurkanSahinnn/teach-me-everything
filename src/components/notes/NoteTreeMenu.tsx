"use client";

// Context menu of the notes tree and the dialogs it opens (delete folder,
// delete note, study material from a folder). Moved out of NoteTree.tsx.

import { useTranslations } from "next-intl";
import {
  useCallback,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { FolderStudyModal } from "@/components/folder-study/FolderStudyModal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  deleteNoteFolder,
  type FolderDeleteMode,
} from "@/lib/db/note-folders";
import { deleteNote } from "@/lib/db/notes";
import { folderSubtree } from "@/lib/notes/tree";
import {
  NoteTreeContextMenu,
  type ContextMenuAction,
  type ContextMenuKind,
} from "./NoteTreeContextMenu";
import {
  DeleteFolderModal,
  type FolderDeleteChoice,
} from "./DeleteFolderModal";
import { DeleteNoteModal } from "./DeleteNoteModal";

type ContextTarget = {
  open: boolean;
  anchor: { x: number; y: number } | null;
  kind: ContextMenuKind;
  id: string;
  /** Folder name / note title for delete-modal hand-off. */
  label: string;
  /** A linked (read-only) vault folder. */
  readOnly: boolean;
};

type DeleteFolderTarget = {
  id: string;
  name: string;
  noteCount: number;
  folderCount: number;
} | null;

type DeleteNoteTarget = { id: string; title: string } | null;

export type UseNoteTreeMenuArgs = {
  workspaceId: string;
  folders: Array<{ id: string; parentId: string | null }>;
  notes: Array<{ id: string; folderId: string | null }>;
  /** Linked vault folders and notes, which TME must not change. */
  locked: ReadonlySet<string>;
  selectedNoteId?: string | undefined;
  descendantsByFolder: (id: string) => Set<string>;
  expandedIds: string[];
  setExpandedFolders: (ids: string[]) => void;
  onCreateNote: (folderId: string | null) => Promise<void>;
  onCreateFolder: (parentId: string | null) => void;
  onStartRename: (kind: ContextMenuKind, id: string, label: string) => void;
};

export type NoteTreeMenuLayerProps = {
  workspaceId: string;
  contextMenu: ContextTarget;
  labels: Record<ContextMenuAction, string>;
  onSelect: (action: ContextMenuAction) => void;
  onCloseMenu: () => void;
  deleteFolderTarget: DeleteFolderTarget;
  onCloseDeleteFolder: () => void;
  onDeleteFolder: (choice: FolderDeleteChoice) => Promise<void>;
  deleteNoteTarget: DeleteNoteTarget;
  onCloseDeleteNote: () => void;
  onDeleteNote: () => Promise<void>;
  studyFolderId: string | null;
  onCloseStudy: () => void;
};

/** Tree writes are fire-and-forget clicks; this is how their failure is shown. */
export function useTreeFailureToast(): (tr: string, en: string, error: unknown) => void {
  const { toast } = useToast();
  const pick = useLocalePick();
  return useCallback(
    (tr: string, en: string, error: unknown) => {
      toast({
        variant: "error",
        title: pick(tr, en),
        description: error instanceof Error ? error.message : String(error),
      });
    },
    [toast, pick],
  );
}

export function useNoteTreeMenu({
  workspaceId,
  folders,
  notes,
  locked,
  selectedNoteId,
  descendantsByFolder,
  expandedIds,
  setExpandedFolders,
  onCreateNote,
  onCreateFolder,
  onStartRename,
}: UseNoteTreeMenuArgs): {
  openContextMenu: (kind: ContextMenuKind, id: string, label: string, event: ReactMouseEvent) => void;
  layerProps: NoteTreeMenuLayerProps;
} {
  const tActions = useTranslations("notes.tree.actions");
  const reportFailure = useTreeFailureToast();
  const [contextMenu, setContextMenu] = useState<ContextTarget>({
    open: false,
    anchor: null,
    kind: "folder",
    id: "",
    label: "",
    readOnly: false,
  });
  const [deleteFolderTarget, setDeleteFolderTarget] =
    useState<DeleteFolderTarget>(null);
  const [deleteNoteTarget, setDeleteNoteTarget] =
    useState<DeleteNoteTarget>(null);
  const [studyFolderId, setStudyFolderId] = useState<string | null>(null);

  const promptDelete = useCallback(
    (kind: ContextMenuKind, id: string, label: string) => {
      if (kind === "note") {
        setDeleteNoteTarget({ id, title: label });
        return;
      }
      const counts = countFolderContents(id, folders, notes);
      setDeleteFolderTarget({
        id,
        name: label,
        noteCount: counts.noteCount,
        folderCount: counts.folderCount,
      });
    },
    [folders, notes],
  );

  const handleDeleteFolder = useCallback(
    async (choice: FolderDeleteChoice) => {
      const target = deleteFolderTarget;
      if (!target) return;
      const mode: FolderDeleteMode = { kind: choice };
      // If the editor is open on a note inside the doomed folder, clear
      // selection so the parent doesn't keep loading a deleted record.
      if (choice === "cascade" && selectedNoteId) {
        const cur = notes.find((n) => n.id === selectedNoteId);
        const cascadeIds = new Set([
          target.id,
          ...descendantsByFolder(target.id),
        ]);
        if (cur && cur.folderId !== null && cascadeIds.has(cur.folderId)) {
          // Selection moves to "no selection" — caller (NoteTree consumer)
          // owns the note id state, but we still drop the folder id from
          // prefs.expandedFolders below so the tree doesn't carry orphans.
        }
      }
      try {
        await deleteNoteFolder(target.id, mode);
      } catch (error) {
        reportFailure("Klasör silinemedi", "Could not delete the folder", error);
        return;
      }
      // Drop the folder + its descendants from the prefs expanded list so
      // a re-created folder with the same id (rare, but possible if a
      // backup is restored) doesn't auto-open.
      const stale = new Set([target.id, ...descendantsByFolder(target.id)]);
      const cleaned = expandedIds.filter((id) => !stale.has(id));
      if (cleaned.length !== expandedIds.length) {
        setExpandedFolders(cleaned);
      }
    },
    [
      deleteFolderTarget,
      selectedNoteId,
      notes,
      descendantsByFolder,
      expandedIds,
      setExpandedFolders,
      reportFailure,
    ],
  );

  const handleDeleteNote = useCallback(async () => {
    const target = deleteNoteTarget;
    if (!target) return;
    try {
      await deleteNote(target.id);
    } catch (error) {
      reportFailure("Not silinemedi", "Could not delete the note", error);
    }
  }, [deleteNoteTarget, reportFailure]);

  // ─── Context menu dispatch ──────────────────────────────────────────────

  const handleMenuSelect = useCallback(
    (action: ContextMenuAction) => {
      const target = contextMenu;
      if (!target.id) return;
      if (action === "study") {
        if (target.kind === "folder") setStudyFolderId(target.id);
        return;
      }
      // Read-only vault folders offer only `study`; never change them.
      if (target.readOnly) return;
      if (action === "new_note") {
        void onCreateNote(target.id);
      } else if (action === "new_folder") {
        onCreateFolder(target.id);
      } else if (action === "rename") {
        onStartRename(target.kind, target.id, target.label);
      } else if (action === "delete") {
        promptDelete(target.kind, target.id, target.label);
      }
    },
    [contextMenu, onCreateNote, onCreateFolder, onStartRename, promptDelete],
  );

  const openContextMenu = useCallback(
    (
      kind: ContextMenuKind,
      id: string,
      label: string,
      event: ReactMouseEvent,
    ) => {
      const readOnly = locked.has(id);
      // A linked vault note has no action TME may take on it.
      if (readOnly && kind === "note") return;
      setContextMenu({
        open: true,
        anchor: { x: event.clientX, y: event.clientY },
        kind,
        id,
        label,
        readOnly,
      });
    },
    [locked],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu((c) => ({ ...c, open: false }));
  }, []);

  const menuLabels = useMemo(
    () => ({
      new_note: tActions("new_note"),
      new_folder: tActions("new_folder"),
      study: tActions("study"),
      rename: tActions("rename"),
      delete: tActions("delete"),
    }),
    [tActions],
  );

  return {
    openContextMenu,
    layerProps: {
      workspaceId,
      contextMenu,
      labels: menuLabels,
      onSelect: handleMenuSelect,
      onCloseMenu: closeContextMenu,
      deleteFolderTarget,
      onCloseDeleteFolder: () => setDeleteFolderTarget(null),
      onDeleteFolder: handleDeleteFolder,
      deleteNoteTarget,
      onCloseDeleteNote: () => setDeleteNoteTarget(null),
      onDeleteNote: handleDeleteNote,
      studyFolderId,
      onCloseStudy: () => setStudyFolderId(null),
    },
  };
}

export function NoteTreeMenuLayer({
  workspaceId,
  contextMenu,
  labels,
  onSelect,
  onCloseMenu,
  deleteFolderTarget,
  onCloseDeleteFolder,
  onDeleteFolder,
  deleteNoteTarget,
  onCloseDeleteNote,
  onDeleteNote,
  studyFolderId,
  onCloseStudy,
}: NoteTreeMenuLayerProps): ReactNode {
  return (
    <>
      {/* Context menu */}
      <NoteTreeContextMenu
        open={contextMenu.open}
        anchor={contextMenu.anchor}
        kind={contextMenu.kind}
        readOnly={contextMenu.readOnly}
        labels={labels}
        onSelect={onSelect}
        onClose={onCloseMenu}
      />

      {/* Delete modals */}
      <DeleteFolderModal
        open={deleteFolderTarget !== null}
        folderName={deleteFolderTarget?.name ?? ""}
        noteCount={deleteFolderTarget?.noteCount ?? 0}
        folderCount={deleteFolderTarget?.folderCount ?? 0}
        onClose={onCloseDeleteFolder}
        onConfirm={onDeleteFolder}
      />
      <DeleteNoteModal
        open={deleteNoteTarget !== null}
        noteTitle={deleteNoteTarget?.title ?? ""}
        onClose={onCloseDeleteNote}
        onConfirm={onDeleteNote}
      />

      {studyFolderId ? (
        <FolderStudyModal
          key={studyFolderId}
          workspaceId={workspaceId}
          folderId={studyFolderId}
          onClose={onCloseStudy}
        />
      ) : null}
    </>
  );
}

// Walk the folder tree to count direct + descendant notes inside a folder.
// Used to populate the "X notes, Y subfolders" copy in DeleteFolderModal.
function countFolderContents(
  folderId: string,
  folders: Array<{ id: string; parentId: string | null }>,
  notes: Array<{ folderId: string | null }>,
): { noteCount: number; folderCount: number } {
  const allFolders = folderSubtree(folderId, folders);
  let noteCount = 0;
  for (const n of notes) {
    if (n.folderId !== null && allFolders.has(n.folderId)) noteCount++;
  }
  return { noteCount, folderCount: allFolders.size - 1 };
}
